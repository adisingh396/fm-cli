//! Possession-phase match engine — 22 individuals interacting, not a team-strength dice roll.
//!
//! A match is a sequence of ~190 possessions. Each possession, the side in
//! control tries to progress through three phases — build-up, progression,
//! final third — and every phase is a contest between a *specific* attacker and
//! a *specific* defender, resolved from their attributes (plus tactics, venue,
//! fatigue and the current scoreline). Nothing here is a flat constant unmoored
//! from the players: pass completion, dribbles, chances, shots, saves, fouls and
//! even injuries all fall out of attribute contests.
//!
//! Emergent properties we rely on instead of special-casing them:
//! - A squad of pure poachers with nobody to supply the final ball creates few
//!   chances, because the final-third phase picks a *creator* weighted by real
//!   creativity — "all poachers is chaotic" falls out of the mechanics.
//! - Assists are credited to whoever actually played the killer pass for *this*
//!   goal, so a 40-goal striker who also creates gets real assists, and
//!   playmakers rack them up. The 59g/3a artefact cannot happen here.
//! - A losing manager pushes the mentality up (scaled by ambition and time
//!   left); the opponent reads the same scoreline and drops off to counter.
//!   Two-legged ties feed the aggregate in, so 3-0 down away starts the return
//!   leg on the front foot.

use rand::Rng;

use crate::model::{Attributes, Foot, Position, Role};
use crate::traits::{self, Trait};

/// A player as the match engine sees them. `id` is the caller's own index
/// (e.g. into the season pool); the engine only reports it back.
#[derive(Clone)]
pub struct MatchPlayer {
    pub id: usize,
    pub pos: Position,
    pub role: Role,
    pub attrs: Attributes,
    /// Starting fatigue, 0.0 fresh .. 1.0 spent (from the season timeline).
    pub start_fatigue: f32,
    /// Morale/adaptation multiplier on ability, ~0.8 .. 1.15.
    pub form: f32,
    pub traits: Vec<Trait>,
    pub weak_foot: u8,
    pub foot: Foot,
}

/// One side's team sheet plus the two manager dials the engine actually uses.
pub struct Side<'a> {
    pub players: &'a [MatchPlayer],
    /// Bench (substitutes) available to this side. Empty for legacy callers.
    pub bench: &'a [MatchPlayer],
    /// Crowd/attendance multiplier scaling home bias (default 1.0).
    pub crowd: f32,
    /// Manager ambition 0.6 (pragmatic) .. 1.5 (gung-ho): sets the resting
    /// mentality and how hard they chase a deficit.
    pub ambition: f32,
    /// Manager quality ~0.82 .. 1.20: a small edge on every contest.
    pub quality: f32,
    /// Own XI strength over the opponent's (1.0 = even), read off the two
    /// lineups' attributes — never reputation. Drives the pre-match tactical
    /// read (underdogs sit off, favourites press on).
    pub threat: f32,
    /// Spatial formation (Track 3): the 11 slot coordinates the shape asks each
    /// starter to occupy. `None` falls back to a neutral 4-4-2 so legacy call
    /// sites still compile and behave exactly as before.
    pub shape: Option<crate::tactics::Shape>,
    /// Team width dial (0..100) and defensive-line dial (0..100) the shape was
    /// warped by — kept separately so the duel layer can read the *intent*
    /// (exposed flanks, high line) not just the resulting coordinates.
    pub width: u8,
    pub defensive_line: u8,
}

impl<'a> Side<'a> {
    /// The effective shape for this side, defaulting to a neutral 4-4-2 when a
    /// caller didn't supply one (tests, observers, the co-op fixture sims).
    pub fn shape(&self) -> crate::tactics::Shape {
        self.shape.unwrap_or(crate::tactics::SHAPE_DEFAULT)
    }
}

pub enum Venue {
    HomeA,
    HomeB,
    Neutral,
}

/// Internal probability diagnostics, not a provider xG/xGOT statistic. Recording
/// these consumes no randomness and never changes how a shot is resolved.
#[derive(Clone, Copy, Debug, Default, serde::Serialize)]
pub struct ShotExecutionAudit {
    pub attempts: u32,
    pub goals: u32,
    pub xg: f64,
    pub conditional_goals: f64,
    pub conditional_variance: f64,
}

impl ShotExecutionAudit {
    pub fn add(&mut self, other: &Self) {
        self.attempts += other.attempts;
        self.goals += other.goals;
        self.xg += other.xg;
        self.conditional_goals += other.conditional_goals;
        self.conditional_variance += other.conditional_variance;
    }

    fn record(&mut self, xg: f32, probability: f32, scored: bool) {
        debug_assert!(probability.is_finite() && (0.0..=1.0).contains(&probability));
        self.attempts += 1;
        self.goals += u32::from(scored);
        self.xg += xg as f64;
        self.conditional_goals += probability as f64;
        self.conditional_variance += probability as f64 * (1.0 - probability as f64);
    }
}

/// Per-player match line. Every counter is accrued from real events.
#[derive(Clone, Debug, Default)]
pub struct MatchStats {
    pub id: usize,
    pub side_a: bool,
    /// True for the starting XI (including men subbed off later); false for
    /// substitutes who came on — the match sheet separates the two.
    pub started: bool,
    pub minutes: u8,
    pub goals: u8,
    pub assists: u8,
    pub shots: u8,
    pub shots_on_target: u8,
    /// Spot kicks taken, included in shots and xG (whether scored or missed).
    pub penalties: u8,
    /// Expected goals accumulated from this player's shots (chance quality).
    pub xg: f32,
    /// Open play, penalty, delivered set piece, direct free kick. Shootout
    /// kicks are excluded. Exposed only in the offline validation export.
    pub shot_execution: [ShotExecutionAudit; 4],
    pub big_chances_created: u8,
    pub big_chances_missed: u8,
    pub key_passes: u8,
    pub passes_att: u16,
    pub passes_cmp: u16,
    pub dribbles_att: u8,
    pub dribbles_cmp: u8,
    pub tackles: u8,
    pub interceptions: u8,
    pub fouls: u8,
    /// Yellow cards received.
    pub yellows: u8,
    /// Sent off (red card).
    pub sent_off: bool,
    /// Goalkeeper saves (on-target shots kept out).
    pub saves: u8,
    /// Kept a clean sheet (GK/defenders of a side that conceded nothing).
    pub clean_sheet: bool,
    /// Additional event evidence for non-scoring roles and the award audit.
    pub evidence: crate::award_evidence::Actions,
    pub rating: f32,
    pub injury_days: u16,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum EventKind {
    Goal,
    /// A goal from a dead ball (corner or free kick) — tracked separately so
    /// set-piece threat shows up in reports and the observer ticker.
    SetPiece,
    Injury,
    Penalty,
    /// A spot kick was taken and missed; unlike a penalty goal this does not
    /// change the score or imply that the goalkeeper made a save.
    PenaltyMiss,
    RedCard,
    YellowCard,
    /// A player going off; `assist` carries his replacement.
    SubOff,
    /// A player coming on; `assist` carries the man he replaced.
    SubOn,
}

#[derive(Clone, Debug)]
pub struct Event {
    pub minute: u8,
    pub side_a: bool,
    pub kind: EventKind,
    /// Caller id of the primary actor (scorer / injured player).
    pub actor: usize,
    /// Caller id of the assister, when there is one.
    pub assist: Option<usize>,
}

#[derive(Clone, Debug, Default)]
pub struct MatchOutcome {
    pub goals_a: u8,
    pub goals_b: u8,
    pub poss_a: u8,
    pub shots_a: u16,
    pub shots_b: u16,
    pub xg_a: f32,
    pub xg_b: f32,
    pub corners_a: u16,
    pub corners_b: u16,
    pub sp_goals_a: u8,
    pub sp_goals_b: u8,
    /// Elapsed minutes, including regulation stoppage and any extra-time period.
    pub duration: u8,
    /// All 22 starters' lines (side_a flag distinguishes teams).
    pub stats: Vec<MatchStats>,
    pub events: Vec<Event>,
    /// Final mentality each manager settled on (−3 very defensive .. 3 very attacking).
    pub end_mentality_a: i8,
    pub end_mentality_b: i8,
    /// Scores after regulation, retained only when a real 30-minute period ran.
    pub regulation_score: Option<(u8, u8)>,
    /// Index separating regulation/stoppage events from extra-time events.
    pub extra_time_event_start: Option<usize>,
    /// Kicks are separate from match goals, shots, xG and player totals.
    pub shootout: Option<Shootout>,
}

#[derive(Clone, Debug)]
pub struct ShootoutKick {
    pub side_a: bool,
    pub taker: usize,
    pub keeper: usize,
    pub scored: bool,
}

#[derive(Clone, Debug)]
pub struct Shootout {
    pub score_a: u16,
    pub score_b: u16,
    pub kicks: Vec<ShootoutKick>,
}

fn wv(v: u8) -> f32 {
    // Keep the match-resolution scale aligned with the calibrated 1..99
    // attribute scale. Elite attributes already gain leverage through the
    // contest and role models; a second nonlinear multiplier here creates
    // unrealistic scoring storms for maxed attackers.
    v as f32
}

/// Pre-match strength ratio between two lineups, read purely off attributes
/// (midfield control + overall quality): (a/b, b/a), clamped to a sane band.
/// Callers set both sides' `threat` from this before simulating, so tactical
/// reads never touch reputation — only the eleven on the pitch.
pub fn threat_ratio(a: &Side, b: &Side) -> (f32, f32) {
    let ra = Rt::new(a, true);
    let rb = Rt::new(b, false);
    let ea = (ra.control() + ra.quality_index()).max(1.0);
    let eb = (rb.control() + rb.quality_index()).max(1.0);
    ((ea / eb).clamp(0.25, 4.0), (eb / ea).clamp(0.25, 4.0))
}

/// The manager's in-match "read": resting mentality set by ambition, then
/// bent by the scoreline (including any first-leg aggregate) and how much time
/// is left. A gung-ho manager 2-0 down at 70' throws bodies forward; a
/// pragmatic one nursing a lead shuts up shop. `threat` is own/opp squad
/// strength: underdogs start cagier (parking the bus against superior sides is
/// read off the matchup, not assigned), favourites start on the front foot.
/// Returns −3..3.
pub fn decide_mentality(
    ambition: f32,
    goal_diff: i32,
    minute: u8,
    quality: f32,
    threat: f32,
) -> i8 {
    // Resting stance: ambitious managers sit a notch higher.
    let mut m = (ambition - 1.0) * 2.0 + (quality - 1.0) * 0.5;
    // Pre-match read of the matchup: half as strong parks the bus, twice as
    // strong comes out to attack. Logarithmic so mismatches saturate. Kept
    // modest — it should tilt cageyness, not lock the whole league in.
    m += 0.5 * (threat.max(0.05).ln() / 2.0f32.ln()).clamp(-1.5, 1.5);
    // How urgent is the clock? Ramps after the hour, peaks at the death.
    let urgency = ((minute as f32 - 45.0) / 45.0).clamp(0.0, 1.0);
    if goal_diff < 0 {
        // Chasing: push up with the deficit, the clock, and ambition.
        let deficit = (-goal_diff) as f32;
        m += (0.9 + urgency * 1.8) * deficit.min(3.0) * (0.6 + ambition * 0.5);
    } else if goal_diff > 0 {
        // Protecting: drop off, harder late and for cautious managers.
        let lead = goal_diff as f32;
        m -= (0.5 + urgency * 1.3) * lead.min(3.0) * (1.4 - ambition * 0.4);
    }
    m.round().clamp(-3.0, 3.0) as i8
}

/// Runtime state for one side. Static per-skill arrays are precomputed once;
/// their *effective* value each contest folds in form and live fatigue.
struct Rt {
    match_minutes: u8,
    substitute_limit: u8,
    p: Vec<MatchPlayer>,
    st: Vec<MatchStats>,
    fat: Vec<f32>,
    /// Individual decay rate multiplier (0.85..1.24): bodies are not equal —
    /// some players fade fast in the final third of a match, others hold
    /// their zip deep into the second half. Derived deterministically from
    /// the caller id, so the same man always fades the same way.
    fat_rate: Vec<f32>,
    out: Vec<bool>,
    /// Bench players available for substitution.
    bench: Vec<MatchPlayer>,
    bench_used: Vec<bool>,
    /// Stats of players who have been substituted off (to be merged into final).
    departed: Vec<MatchStats>,
    /// Position of each departed player, aligned with `departed` — needed to
    /// rate their banked line (defenders/keepers are scored differently).
    departed_pos: Vec<Position>,
    /// Elapsed regulation minute at entry (0 = kick-off).
    entry: Vec<u8>,
    subs_made: u8,
    side_a: bool,
    /// Set when the side is short a player (red card or injury) and the bench
    /// should be raided at the next substitution window.
    subs_pending_cover: bool,
    /// Spatial slot each player occupies (Track 3). Index-aligned with `p`.
    /// Derived from the side's `Shape`; when a caller supplies no shape this is
    /// the neutral 4-4-2 coordinates, so geometry always exists.
    slot: Vec<crate::tactics::Slot>,
    /// The full formation shape (for flank-coverage reads on the defending side).
    shape: crate::tactics::Shape,
    /// Width dial the shape was warped by (0..100); reads flank exposure.
    width: u8,
    /// Defensive-line dial (0..100); reads how high the block sits.
    def_line: u8,
    passing: Vec<f32>,
    dribble: Vec<f32>,
    creation: Vec<f32>,
    finish: Vec<f32>,
    defend: Vec<f32>,
    press: Vec<f32>,
    aerial: Vec<f32>,
    gk: Vec<f32>,
    /// How often the player shoots when a chance falls his way — from his role
    /// (which itself comes from his attributes). Finishers hunt shots, deep
    /// playmakers and anchors recycle instead. This is what stops a Rodri-type
    /// topping a scoring chart while keeping Bellingham-types chipping in.
    shoot_tend: Vec<f32>,
    ambition: f32,
    quality: f32,
    goals: u8,
    corners_won: u16,
    sp_goals: u8,
    /// This side's most dangerous finisher (set pre-match): the man the
    /// opposition's marker will shadow into every duel.
    danger: Option<usize>,
    /// This side's designated stopper (set pre-match): shadows the
    /// opponent's danger man. Shadowing only works if he's good enough.
    marker: Option<usize>,
}

/// Shooting tendency by role: the shot-hunting of a poacher vs the restraint
/// of a holding midfielder, emerging from where each role operates.
fn open_play_execution(
    neutral_probability: f32,
    finishing: f32,
    effective_finishing: f32,
    keeper: f32,
) -> f32 {
    // Finishing is a real edge, but should not turn a good chance into a
    // near-certain goal on top of the chance-quality model. A 99-rated
    // finisher is capped at a 12% execution lift over neutral; ordinary elite
    // profiles (around 90-94) receive a smaller 7-10% lift.
    let skill = (1.0 + (finishing - 75.0) / 200.0).clamp(0.75, 1.15);
    let residual_fatigue = if finishing > 0.0 {
        (0.94 + 0.06 * effective_finishing / finishing).clamp(0.94, 1.0)
    } else {
        0.94
    };
    let goalkeeper = (1.0 - (keeper - 75.0) / 250.0).clamp(0.88, 1.12);
    (neutral_probability * skill * residual_fatigue * goalkeeper).clamp(0.0, 0.95)
}

fn shoot_tendency(role: Role) -> f32 {
    match role {
        Role::Poacher => 1.55,
        Role::TargetMan => 1.40,
        Role::InsideForward => 1.35,
        Role::ShadowStriker => 1.25,
        Role::FalseNine => 0.90,
        Role::Winger => 0.85,
        Role::AdvancedPlaymaker => 0.85,
        Role::BoxToBox => 0.65,
        Role::WingBack => 0.5,
        Role::DeepLyingPlaymaker => 0.5,
        Role::FullBack => 0.35,
        Role::Anchor => 0.35,
        Role::CentralDefender | Role::BallPlayingDefender => 0.3,
        Role::Goalkeeper | Role::SweeperKeeper => 0.0,
    }
}

/// Creative roles can be dual threats. A technically gifted scorer playing
/// between the lines should not inherit the same shot restraint as a pure
/// provider with little shooting ability.
fn scoring_creator(a: &Attributes) -> f32 {
    (((a.shooting as f32 * 0.65 + a.composure as f32 * 0.35) - 75.0) / 20.0).clamp(0.0, 1.0)
}

/// Convert a creator/finisher-versus-defender skill mismatch into a chance-mix
/// shift. Close contests retain the original calibration; when an attacker is
/// clearly beyond the opposing line, the model should create materially better
/// openings rather than merely allowing a few more poor shots. This is a shared
/// attribute-based effect, not a name, team or competition bonus.
fn mismatch_chance_shift(gap: f32) -> f32 {
    (gap / 150.0).clamp(-0.06, 0.14)
}

impl Rt {
    fn new(side: &Side, side_a: bool) -> Rt {
        let n = side.players.len();
        let shape = side.shape();
        let mut rt = Rt {
            match_minutes: 90,
            substitute_limit: 5,
            p: side.players.to_vec(),
            st: Vec::with_capacity(n),
            fat: vec![0.0; n],
            fat_rate: side
                .players
                .iter()
                .map(|mp| {
                    let h = (mp.id as u32).wrapping_mul(2654435761) >> 16;
                    0.92 + (h % 18) as f32 / 100.0
                })
                .collect(),
            out: vec![false; n],
            bench: side.bench.to_vec(),
            bench_used: vec![false; side.bench.len()],
            departed: Vec::new(),
            departed_pos: Vec::new(),
            entry: vec![0; n],
            subs_made: 0,
            side_a,
            subs_pending_cover: false,
            slot: Vec::with_capacity(n),
            shape,
            width: side.width,
            def_line: side.defensive_line,
            passing: Vec::with_capacity(n),
            dribble: Vec::with_capacity(n),
            creation: Vec::with_capacity(n),
            finish: Vec::with_capacity(n),
            defend: Vec::with_capacity(n),
            press: Vec::with_capacity(n),
            aerial: Vec::with_capacity(n),
            gk: Vec::with_capacity(n),
            shoot_tend: Vec::with_capacity(n),
            ambition: side.ambition,
            quality: side.quality,
            goals: 0,
            corners_won: 0,
            sp_goals: 0,
            danger: None,
            marker: None,
        };
        for mp in side.players {
            let a = &mp.attrs;
            rt.st.push(MatchStats {
                id: mp.id,
                side_a,
                started: true,
                minutes: 90,
                rating: 6.0,
                ..Default::default()
            });
            // Trait multipliers (light, surgical).
            let tr = &mp.traits;
            let has = |t: Trait| traits::has(tr, t);

            let mut passing = wv(a.passing) * 0.42
                + wv(a.vision) * 0.24
                + wv(a.composure) * 0.14
                + wv(a.first_touch) * 0.20;
            if has(Trait::TikiTaka) {
                passing *= 1.03;
            }

            let mut dribble = wv(a.dribbling) * 0.46 + wv(a.pace) * 0.30 + wv(a.first_touch) * 0.24;
            if has(Trait::Rapid) || has(Trait::QuickStep) || has(Trait::Trickster) {
                dribble *= 1.05;
            }

            let mut creation = wv(a.vision) * 0.40 + wv(a.passing) * 0.35 + wv(a.dribbling) * 0.25;
            if has(Trait::IncisivePass) || has(Trait::Inventive) {
                creation *= 1.05;
            }

            // Pace influences dribbling, pressing and reaching space. Once a
            // shot is available, ball-striking, composure and touch determine
            // execution; losing sprint speed must not also erase finishing.
            let mut finish =
                wv(a.shooting) * 0.60 + wv(a.composure) * 0.25 + wv(a.first_touch) * 0.15;
            if has(Trait::FinesseShot) || has(Trait::LowDrivenShot) || has(Trait::Gamechanger) {
                finish *= 1.04;
            }
            if has(Trait::Acrobatic) {
                finish *= 1.03;
            }

            let defend = wv(a.tackling) * 0.40
                + wv(a.strength) * 0.20
                + wv(a.pace) * 0.15
                + wv(a.vision) * 0.25;

            let press = wv(a.stamina) * 0.40 + wv(a.tackling) * 0.35 + wv(a.pace) * 0.25;

            let mut aerial = wv(a.heading) * 0.6 + wv(a.strength) * 0.4;
            if has(Trait::PowerHeader) || has(Trait::PrecisionHeader) {
                aerial *= 1.05;
            }

            let mut gk = wv(a.goalkeeping) * 0.82 + wv(a.composure) * 0.18;
            if has(Trait::KeeperSweep) || has(Trait::KeeperRush) {
                gk *= 1.04;
            }

            rt.passing.push(passing);
            rt.dribble.push(dribble);
            rt.creation.push(creation);
            rt.finish.push(finish);
            rt.defend.push(defend);
            rt.press.push(press);
            rt.aerial.push(aerial);
            rt.gk.push(gk);
            let scoring = scoring_creator(a);
            let dual_threat = match mp.role {
                Role::AdvancedPlaymaker => scoring * 0.70,
                Role::FalseNine => scoring * 0.40,
                _ => 0.0,
            };
            rt.shoot_tend.push(shoot_tendency(mp.role) + dual_threat);
        }
        // Geometry: slot i takes the i-th formation coordinate. Fewer than 11
        // starters (tests) reuse the leading slots; extra players fall back to
        // their line's zone so every participant always has a coordinate.
        for (i, mp) in side.players.iter().enumerate() {
            let s = if i < shape.slots.len() {
                shape.slots[i]
            } else {
                let z = match mp.pos {
                    Position::GK => crate::tactics::Slot::new(50, 6),
                    Position::DEF => crate::tactics::Slot::new(50, 22),
                    Position::MID => crate::tactics::Slot::new(50, 48),
                    Position::FWD => crate::tactics::Slot::new(50, 74),
                };
                z
            };
            rt.slot.push(s);
        }
        rt
    }

    /// A replacement occupies the same spatial slot, not the outgoing man's
    /// abilities. Use the same attribute/trait mapping as at kick-off.
    fn refresh_skills(&mut self, i: usize) {
        let fresh = Rt::new(
            &Side {
                players: std::slice::from_ref(&self.p[i]),
                bench: &[],
                ambition: self.ambition,
                quality: self.quality,
                threat: 1.0,
                shape: None,
                width: self.width,
                defensive_line: self.def_line,
                crowd: 1.0,
            },
            self.side_a,
        );
        self.passing[i] = fresh.passing[0];
        self.dribble[i] = fresh.dribble[0];
        self.creation[i] = fresh.creation[0];
        self.finish[i] = fresh.finish[0];
        self.defend[i] = fresh.defend[0];
        self.press[i] = fresh.press[0];
        self.aerial[i] = fresh.aerial[0];
        self.gk[i] = fresh.gk[0];
        self.shoot_tend[i] = fresh.shoot_tend[0];
    }

    /// Effective value of a base skill for player `i`: ability × form, docked by
    /// however gassed they are (start fatigue + what they've burned in-match).
    fn eff(&self, i: usize, base: &[f32]) -> f32 {
        let f = (self.p[i].start_fatigue + self.fat[i]).min(0.75);
        base[i] * self.p[i].form * (1.0 - f * 0.42)
    }

    /// Reading a defence and weighting a pass survive tired legs better than
    /// repeated sprints or duels. Fatigue still matters, without treating a
    /// veteran's vision as though it were his sprint speed.
    fn creative_eff(&self, i: usize) -> f32 {
        let f = (self.p[i].start_fatigue + self.fat[i]).min(0.75);
        self.creation[i] * self.p[i].form * (1.0 - f * 0.22)
    }

    fn creator_candidates(&self) -> Vec<(usize, f32)> {
        (0..self.p.len())
            .filter(|&i| !self.out[i] && !self.is_gk(i))
            .map(|i| {
                let role = match self.p[i].role {
                    Role::AdvancedPlaymaker | Role::FalseNine => 1.55,
                    Role::DeepLyingPlaymaker | Role::Winger => 1.20,
                    Role::Poacher | Role::TargetMan => 0.65,
                    _ => 1.0,
                };
                let zone =
                    crate::tactics::phase_weight(self.slot[i].y, crate::tactics::FINAL_THIRD_Y);
                (
                    i,
                    self.creative_eff(i).max(1.0).powf(2.0)
                        * self.pos_w(i, 0.95, 1.35, 0.45, 0.0)
                        * (0.4 + 0.6 * zone)
                        * role,
                )
            })
            .collect()
    }

    fn is_gk(&self, i: usize) -> bool {
        self.p[i].pos == Position::GK
    }

    /// Position weight for a phase group (how much this line takes part).
    fn pos_w(&self, i: usize, fwd: f32, mid: f32, def: f32, gkw: f32) -> f32 {
        match self.p[i].pos {
            Position::FWD => fwd,
            Position::MID => mid,
            Position::DEF => def,
            Position::GK => gkw,
        }
    }

    /// Candidate (index, weight) list for a phase, skipping injured players.
    fn group(&self, base: &[f32], fwd: f32, mid: f32, def: f32, gkw: f32) -> Vec<(usize, f32)> {
        (0..self.p.len())
            .filter(|&i| !self.out[i])
            .map(|i| {
                (
                    i,
                    self.eff(i, base).max(1.0) * self.pos_w(i, fwd, mid, def, gkw),
                )
            })
            .filter(|&(_, w)| w > 0.0)
            .collect()
    }

    /// Geometry-aware phase candidates (Track 3). Same as `group`, but each
    /// player's weight is additionally scaled by how close his *slot* sits to
    /// the zone the phase is contested in — so the man picked to build up is a
    /// deep-lying body, the progressor is a midfielder, and the creator lives
    /// between the lines, exactly as the shape places them. `phase_y` is the
    /// phase's centre band (BUILDUP_Y / PROGRESSION_Y / FINAL_THIRD_Y).
    fn phase_group(
        &self,
        base: &[f32],
        fwd: f32,
        mid: f32,
        def: f32,
        gkw: f32,
        phase_y: u8,
    ) -> Vec<(usize, f32)> {
        (0..self.p.len())
            .filter(|&i| !self.out[i])
            .map(|i| {
                let pw = crate::tactics::phase_weight(self.slot[i].y, phase_y);
                (
                    i,
                    self.eff(i, base).max(1.0)
                        * self.pos_w(i, fwd, mid, def, gkw)
                        * (0.4 + 0.6 * pw),
                )
            })
            .filter(|&(_, w)| w > 0.0)
            .collect()
    }

    /// The man the opposition must stop: best effective finishing among
    /// outfield players. Keepers are never the danger man.
    fn danger_man(&self) -> Option<usize> {
        (0..self.p.len())
            .filter(|&i| !self.out[i] && !self.is_gk(i))
            .max_by(|&a, &b| {
                self.eff(a, &self.finish)
                    .partial_cmp(&self.eff(b, &self.finish))
                    .unwrap_or(std::cmp::Ordering::Equal)
            })
    }

    /// The designated stopper: best effective defending among defenders and
    /// midfielders. Forwards don't man-mark.
    fn stopper(&self) -> Option<usize> {
        (0..self.p.len())
            .filter(|&i| !self.out[i] && matches!(self.p[i].pos, Position::DEF | Position::MID))
            .max_by(|&a, &b| {
                self.eff(a, &self.defend)
                    .partial_cmp(&self.eff(b, &self.defend))
                    .unwrap_or(std::cmp::Ordering::Equal)
            })
    }

    /// Who gets on the end of a chance: effective finishing × line × role
    /// tendency, with skill used once at this selection stage. Chance quality
    /// and execution reward the selected player's ability separately. Earlier
    /// goals neither create a hot-hand supply bonus nor trigger a record cap.
    /// Defensive attention responds to observed shots, not their lucky outcome.
    /// `marked`: this side's danger man, when the opponent assigned a shadow —
    /// his team looks elsewhere a little more, feeding the others instead.
    fn shoot_candidates(&self, marked: Option<usize>) -> Vec<(usize, f32)> {
        (0..self.p.len())
            .filter(|&i| !self.out[i] && self.shoot_tend[i] > 0.0)
            .map(|i| {
                let finish_eff = self.eff(i, &self.finish).max(1.0);
                let attention =
                    1.0 / (1.0 + 0.42 * (self.st[i].shots.min(10) as f32 - 3.0).max(0.0));
                let shadowed = if Some(i) == marked { 0.92 } else { 1.0 };
                (
                    i,
                    finish_eff
                        * self.pos_w(i, 1.25, 0.95, 0.25, 0.0)
                        * self.shoot_tend[i]
                        * attention
                        * shadowed,
                )
            })
            .filter(|&(_, w)| w > 0.0)
            .collect()
    }

    /// Team control index: the technical level of the players who dominate
    /// midfield, so a side that is out-passed genuinely sees less of the ball.
    fn control(&self) -> f32 {
        let mut vals: Vec<f32> = (0..self.p.len())
            .filter(|&i| !self.out[i])
            .map(|i| self.eff(i, &self.passing) * self.pos_w(i, 0.7, 1.0, 0.6, 0.1))
            .collect();
        vals.sort_by(|a, b| b.partial_cmp(a).unwrap_or(std::cmp::Ordering::Equal));
        let take = vals.iter().take(5);
        let n = take.len().max(1) as f32;
        vals.iter().take(5).sum::<f32>() / n
    }

    /// Overall squad quality on the pitch: the mean effective ability of the
    /// XI, each judged in the phase their line lives in. This is what makes a
    /// genuinely stronger squad dominate the ball (and so the result) instead
    /// of every game drifting toward a coin-flip on compressed attributes.
    fn quality_index(&self) -> f32 {
        let mut sum = 0.0f32;
        let mut n = 0.0f32;
        for i in 0..self.p.len() {
            if self.out[i] {
                continue;
            }
            let s = match self.p[i].pos {
                Position::GK => self.eff(i, &self.gk),
                Position::DEF => self.eff(i, &self.defend),
                Position::MID => (self.eff(i, &self.passing) + self.eff(i, &self.defend)) * 0.5,
                Position::FWD => (self.eff(i, &self.finish) + self.eff(i, &self.creation)) * 0.5,
            };
            sum += s;
            n += 1.0;
        }
        if n > 0.0 {
            sum / n
        } else {
            70.0
        }
    }

    fn gk_index(&self) -> Option<usize> {
        (0..self.p.len()).find(|&i| self.is_gk(i) && !self.out[i])
    }

    fn add_fatigue(&mut self, i: usize, base: f32) {
        // Low-stamina players tire faster, and each body has its own decay
        // rate (fat_rate): the effect compounds late on, so an unlucky
        // quick-fader can be running on empty by the 70th while his
        // team-mate still has his legs.
        let stam = self.p[i].attrs.stamina as f32;
        self.fat[i] += base * self.fat_rate[i] * (1.0 + (200.0 - stam).max(0.0) / 300.0);
    }
}

fn logistic(x: f32) -> f32 {
    1.0 / (1.0 + (-x).exp())
}

/// Line index for a position: GK 0, DEF 1, MID 2, FWD 3.
fn line_of(pos: crate::model::Position) -> usize {
    crate::engine::line_of(pos)
}

/// Per-hard-foul injury probability, entirely a function of the challenge
/// intensity, the victim's robustness (strength + stamina), and how spent the
/// victim already is. No fixed "0.1 chance" anywhere — a fresh, powerful player
/// shrugs off challenges a slight, exhausted one cannot.
pub fn injury_chance(intensity: f32, robust: f32, victim_fatigue: f32) -> f32 {
    logistic((intensity - robust) / 87.0 + victim_fatigue * 1.2 - 3.2).clamp(0.0, 0.4)
}

/// Attribute contest → success probability, clamped away from certainty so
/// upsets remain possible. `bias` nudges in raw skill points. The raw ability
/// gap saturates slowly (even +20 mismatches win phases, not whole matches —
/// otherwise dominant sides manufacture 30-shot games), while the tactical
/// bias stays sharp, so mentality and pressing still swing duels.
fn contest(att: f32, def: f32, bias: f32) -> f32 {
    logistic((att - def) / 110.0 + bias / 55.0).clamp(0.03, 0.97)
}

/// Isolated 1v1 contest for man-marked duels: the marker shadows his man away
/// from help, so the raw quality gap decides steeply — an elite stopper holds
/// a star to scraps while a weak one gets destroyed, exactly as it should be.
/// Even matchups resolve near coin-flips, same as the zonal version.
fn contest_iso(att: f32, def: f32, bias: f32) -> f32 {
    logistic((att - def) / 45.0 + bias / 55.0).clamp(0.03, 0.97)
}

/// Not every lost ball is a *credited* defensive action by a named player —
/// most are just misplaced passes. Better readers/tacklers claim a bigger
/// share, so the season leaderboard lands where real data sits (a top ball-
/// winner around 120-180 combined, not 400+).
fn credited(defender_skill: f32, rng: &mut impl Rng) -> bool {
    let p = logistic((defender_skill - 190.0) / 67.0).clamp(0.08, 0.5);
    rng.gen::<f32>() < p
}

fn wpick(cands: &[(usize, f32)], rng: &mut impl Rng) -> Option<usize> {
    let tot: f32 = cands.iter().map(|&(_, w)| w).sum();
    if tot <= 0.0 {
        return None;
    }
    let mut r = rng.gen::<f32>() * tot;
    for &(i, w) in cands {
        if r < w {
            return Some(i);
        }
        r -= w;
    }
    cands.last().map(|&(i, _)| i)
}

/// Designated dead-ball takers are selected from the players actually on the
/// pitch. Attribute quality leads; position/role only breaks the common case
/// where a forward and defender happen to have similar raw scores.
fn penalty_taker(rt: &Rt) -> Option<usize> {
    (0..rt.p.len())
        .filter(|&i| !rt.out[i] && !rt.is_gk(i))
        .max_by(|&i, &j| {
            let skill = |k: usize| {
                let p = &rt.p[k];
                let role = match (p.pos, p.role) {
                    (Position::FWD, Role::Poacher | Role::TargetMan | Role::FalseNine) => 15.0,
                    (Position::FWD, _) => 12.0,
                    (Position::MID, Role::AdvancedPlaymaker | Role::ShadowStriker) => 8.0,
                    (Position::MID, _) => 4.0,
                    _ => 0.0,
                };
                0.60 * p.attrs.shooting as f32 + 0.40 * p.attrs.composure as f32 + role
            };
            skill(i)
                .total_cmp(&skill(j))
                .then_with(|| rt.p[j].id.cmp(&rt.p[i].id))
        })
}

fn free_kick_taker(rt: &Rt) -> Option<usize> {
    (0..rt.p.len())
        .filter(|&i| !rt.out[i] && !rt.is_gk(i))
        .max_by(|&i, &j| {
            let skill = |k: usize| {
                let p = &rt.p[k];
                0.45 * p.attrs.shooting as f32
                    + 0.35 * p.attrs.passing as f32
                    + 0.20 * p.attrs.composure as f32
                    + if p.pos == Position::MID { 3.0 } else { 0.0 }
            };
            skill(i)
                .total_cmp(&skill(j))
                .then_with(|| rt.p[j].id.cmp(&rt.p[i].id))
        })
}

fn corner_taker(rt: &Rt) -> Option<usize> {
    (0..rt.p.len())
        .filter(|&i| !rt.out[i] && !rt.is_gk(i))
        .max_by(|&i, &j| {
            let skill = |k: usize| {
                let p = &rt.p[k];
                // Prefer a provider over removing an equally capable central
                // forward from the box, but never exclude a better winger.
                let role = match p.role {
                    Role::Winger | Role::AdvancedPlaymaker | Role::DeepLyingPlaymaker => 3.0,
                    Role::Poacher | Role::TargetMan => -5.0,
                    _ => 0.0,
                };
                0.65 * p.attrs.passing as f32
                    + 0.25 * p.attrs.vision as f32
                    + 0.10 * p.attrs.composure as f32
                    + role
            };
            skill(i)
                .total_cmp(&skill(j))
                .then_with(|| rt.p[j].id.cmp(&rt.p[i].id))
        })
}

/// Simulate one match. `agg` is the aggregate carried in from a previous leg
/// (a_prev, b_prev); pass (0, 0) for a one-off. Managers read the running
/// aggregate, so second legs of ties play to the tie, not just the day.
pub fn simulate(
    a: &Side,
    b: &Side,
    venue: Venue,
    agg: (u8, u8),
    rng: &mut impl Rng,
) -> MatchOutcome {
    simulate_in_environment(a, b, venue, agg, 1.0, rng)
}

/// Competition-level opportunity volume, calibrated offline across full
/// seasons. No target score, player identity or runtime goal feedback enters
/// the contests. Cups and unmeasured competitions keep the neutral rate.
pub fn simulate_in_environment(
    a: &Side,
    b: &Side,
    venue: Venue,
    agg: (u8, u8),
    possession_rate: f32,
    rng: &mut impl Rng,
) -> MatchOutcome {
    simulate_with_rules(a, b, venue, agg, possession_rate, false, rng)
}

/// A settling leg/final continues the same runtime state into extra time.
/// Aggregate is in the CURRENT venue's orientation; first legs use normal play.
pub fn simulate_knockout(
    a: &Side,
    b: &Side,
    venue: Venue,
    agg: (u8, u8),
    possession_rate: f32,
    rng: &mut impl Rng,
) -> MatchOutcome {
    simulate_with_rules(a, b, venue, agg, possession_rate, true, rng)
}

fn simulate_with_rules(
    a: &Side,
    b: &Side,
    venue: Venue,
    agg: (u8, u8),
    possession_rate: f32,
    must_resolve: bool,
    rng: &mut impl Rng,
) -> MatchOutcome {
    let mut ra = Rt::new(a, true);
    let mut rb = Rt::new(b, false);

    let home_bias_base = match venue {
        Venue::HomeA => 0.28,
        Venue::HomeB => -0.28,
        Venue::Neutral => 0.0,
    };
    // --- Track 4: the crowd. The home lift scales with the `crowd` factor a
    // caller supplies (season layer can later feed real attendance), so a
    // packed stadium genuinely lifts its side and an empty one doesn't.
    let home_bias_a = home_bias_base * (a.crowd * 0.75 + b.crowd * -0.25).clamp(0.4, 1.4);

    // --- Track 4: injury time. Added minutes emerge from what actually
    // happened: fouls, injuries and stoppages (subs) all eat the clock, and
    // time-wasting managers drag it out. Base 2-5 min per the whole match.
    let rate = if possession_rate.is_finite() {
        possession_rate.clamp(0.75, 1.25)
    } else {
        1.0
    };
    let base_drives = (190.0 * rate).round() as usize;

    let mut poss_a: u16 = 0;
    let (mut shots_a, mut shots_b) = (0u16, 0u16);
    let mut events: Vec<Event> = Vec::new();

    // Pre-match game-planning, read off the two XIs: each side identifies the
    // opponent's danger man and assigns its best stopper to shadow him all
    // game. And if the mismatch is stark (a monster against an overmatched
    // back line), the exposed side starts a notch more cautious — managers
    // game-plan around individuals, not just team strength.
    ra.danger = ra.danger_man();
    rb.danger = rb.danger_man();
    ra.marker = ra.stopper();
    rb.marker = rb.stopper();
    let caution_a = match (rb.danger, ra.marker) {
        (Some(m), Some(k)) => {
            let gap = rb.eff(m, &rb.finish) - ra.eff(k, &ra.defend);
            if gap > 30.0 {
                -2
            } else if gap > 18.0 {
                -1
            } else {
                0
            }
        }
        _ => 0,
    };
    let caution_b = match (ra.danger, rb.marker) {
        (Some(m), Some(k)) => {
            let gap = ra.eff(m, &ra.finish) - rb.eff(k, &rb.defend);
            if gap > 30.0 {
                -2
            } else if gap > 18.0 {
                -1
            } else {
                0
            }
        }
        _ => 0,
    };

    let mut ment_a: i8 =
        (decide_mentality(ra.ambition, 0, 1, ra.quality, a.threat) + caution_a).clamp(-3, 3);
    let mut ment_b: i8 =
        (decide_mentality(rb.ambition, 0, 1, rb.quality, b.threat) + caution_b).clamp(-3, 3);

    for d in 0..base_drives {
        let minute = (d * 90 / base_drives) as u8 + 1;

        // Managers re-read the game every ~5 minutes, aggregate included. The
        // pre-match caution for a mismatched danger man persists underneath.
        if d % 10 == 0 {
            let gd_a = (ra.goals as i32 + agg.0 as i32) - (rb.goals as i32 + agg.1 as i32);
            ment_a = (decide_mentality(ra.ambition, gd_a, minute, ra.quality, a.threat)
                + caution_a)
                .clamp(-3, 3);
            ment_b = (decide_mentality(rb.ambition, -gd_a, minute, rb.quality, b.threat)
                + caution_b)
                .clamp(-3, 3);
        }

        // Possession is decided by who is better on the ball *and* by overall
        // squad quality — a stronger side sees more of the ball, so it takes
        // more shots and wins more often (fewer coin-flip draws, fewer minnows
        // lifting cups). Attributes are compressed in the data, so the quality
        // gap is deliberately amplified to restore real separation; none of it
        // is a per-team constant — it all comes off the eleven on the pitch.
        // The total edge saturates: real possession caps around 75/25 no matter
        // how vast the gulf (even Guardiola's sides rarely top 72%), so runaway
        // 85%+ ball-hoarding — and the 30-shot games it manufactures — cannot
        // happen.
        let ctrl = ((ra.control() - rb.control()) / 37.0
            + (ra.quality_index() - rb.quality_index()) / 38.0
            + home_bias_a
            + (ment_a - ment_b) as f32 * 0.05
            + (ra.quality - rb.quality) * 0.7)
            .clamp(-1.1, 1.1);
        let attacking_a = rng.gen::<f32>() < logistic(ctrl);
        if attacking_a {
            poss_a += 1;
            drive(
                &mut ra,
                &mut rb,
                ment_a,
                ment_b,
                minute,
                true,
                &mut shots_a,
                &mut events,
                rng,
            );
        } else {
            drive(
                &mut rb,
                &mut ra,
                ment_b,
                ment_a,
                minute,
                false,
                &mut shots_b,
                &mut events,
                rng,
            );
        }

        // --- Track 4: substitutions. Checked every ~9 drives (≈5 match
        // minutes) at natural breaks in play. Each side reads its own
        // scoreline (with any first-leg aggregate folded in).
        if d % 9 == 8 {
            let gd_sub = (ra.goals as i32 + agg.0 as i32) - (rb.goals as i32 + agg.1 as i32);
            maybe_substitute(&mut ra, minute, ment_a, gd_sub, &mut events, rng);
            maybe_substitute(&mut rb, minute, ment_b, -gd_sub, &mut events, rng);
        }
    }

    // Injury time: extend the match with extra drives past the 90', derived
    // from accumulated fouls/injuries — late drama has somewhere to live.
    let added = added_minutes(&ra, &rb, rng);
    let extra = added as usize * base_drives / 90;
    for d in 0..extra {
        let minute = 91 + (d * added as usize / extra) as u8;
        let gd_a = (ra.goals as i32 + agg.0 as i32) - (rb.goals as i32 + agg.1 as i32);
        let ment_a2 = (decide_mentality(ra.ambition, gd_a, minute, ra.quality, a.threat)
            + caution_a)
            .clamp(-3, 3);
        let ment_b2 = (decide_mentality(rb.ambition, -gd_a, minute, rb.quality, b.threat)
            + caution_b)
            .clamp(-3, 3);
        let ctrl = ((ra.control() - rb.control()) / 37.0
            + (ra.quality_index() - rb.quality_index()) / 38.0
            + home_bias_a
            + (ment_a2 - ment_b2) as f32 * 0.05
            + (ra.quality - rb.quality) * 0.7)
            .clamp(-1.1, 1.1);
        let attacking_a = rng.gen::<f32>() < logistic(ctrl);
        if attacking_a {
            poss_a += 1;
            drive(
                &mut ra,
                &mut rb,
                ment_a2,
                ment_b2,
                minute,
                true,
                &mut shots_a,
                &mut events,
                rng,
            );
        } else {
            drive(
                &mut rb,
                &mut ra,
                ment_b2,
                ment_a2,
                minute,
                false,
                &mut shots_b,
                &mut events,
                rng,
            );
        }
    }
    let mut total_drives = base_drives + extra;
    let mut regulation_score = None;
    let mut extra_time_event_start = None;
    let mut shootout = None;
    if must_resolve && ra.goals as u16 + agg.0 as u16 == rb.goals as u16 + agg.1 as u16 {
        regulation_score = Some((ra.goals, rb.goals));
        extra_time_event_start = Some(events.len());
        ra.match_minutes = 120;
        rb.match_minutes = 120;
        ra.substitute_limit = 6;
        rb.substitute_limit = 6;
        // Two fifteen-minute periods, preserving current players, dismissals,
        // fatigue, bench use and all regulation statistics. ET clock is 91-120;
        // its separate event boundary distinguishes 90+ stoppage events.
        for half in 0..2 {
            let drives = (base_drives as f32 / 6.0).round() as usize;
            for d in 0..drives {
                let minute = 91 + half * 15 + (d * 15 / drives) as u8;
                let gd = ra.goals as i32 + agg.0 as i32 - rb.goals as i32 - agg.1 as i32;
                ment_a = decide_mentality(ra.ambition, gd, minute, ra.quality, a.threat);
                ment_b = decide_mentality(rb.ambition, -gd, minute, rb.quality, b.threat);
                let ctrl = ((ra.control() - rb.control()) / 37.0
                    + (ra.quality_index() - rb.quality_index()) / 38.0
                    + home_bias_a
                    + (ment_a - ment_b) as f32 * 0.05
                    + (ra.quality - rb.quality) * 0.7)
                    .clamp(-1.1, 1.1);
                if rng.gen::<f32>() < logistic(ctrl) {
                    poss_a += 1;
                    drive(
                        &mut ra,
                        &mut rb,
                        ment_a,
                        ment_b,
                        minute,
                        true,
                        &mut shots_a,
                        &mut events,
                        rng,
                    );
                } else {
                    drive(
                        &mut rb,
                        &mut ra,
                        ment_b,
                        ment_a,
                        minute,
                        false,
                        &mut shots_b,
                        &mut events,
                        rng,
                    );
                }
                if d % 9 == 8 {
                    maybe_substitute(&mut ra, minute, ment_a, gd, &mut events, rng);
                    maybe_substitute(&mut rb, minute, ment_b, -gd, &mut events, rng);
                }
            }
            total_drives += drives;
        }
        if ra.goals as u16 + agg.0 as u16 == rb.goals as u16 + agg.1 as u16 {
            shootout = Some(take_shootout(&ra, &rb, rng));
        }
    }

    finalize_ratings(&mut ra, rb.goals);
    finalize_ratings(&mut rb, ra.goals);

    let poss = ((poss_a as f32 / total_drives as f32) * 100.0).round() as u8;
    // Merge the starting sheets with the banked lines of everyone substituted
    // off, so a sub who scored keeps his goal in the final report.
    let mut stats = ra.st.clone();
    stats.extend(ra.departed.iter().cloned());
    stats.extend(rb.st.iter().cloned());
    stats.extend(rb.departed.iter().cloned());
    // One ledger for every shot, including corners and free kicks. Deriving
    // totals here prevents a team/player xG discrepancy in CLI and web reports.
    let xg_a = stats.iter().filter(|s| s.side_a).map(|s| s.xg).sum();
    let xg_b = stats.iter().filter(|s| !s.side_a).map(|s| s.xg).sum();

    MatchOutcome {
        goals_a: ra.goals,
        goals_b: rb.goals,
        poss_a: poss,
        shots_a,
        shots_b,
        xg_a,
        xg_b,
        corners_a: ra.corners_won,
        corners_b: rb.corners_won,
        sp_goals_a: ra.sp_goals,
        sp_goals_b: rb.sp_goals,
        duration: if regulation_score.is_some() {
            120 + added
        } else {
            90 + added
        },
        stats,
        events,
        end_mentality_a: ment_a,
        end_mentality_b: ment_b,
        regulation_score,
        extra_time_event_start,
        shootout,
    }
}

fn take_shootout(ra: &Rt, rb: &Rt, rng: &mut impl Rng) -> Shootout {
    let eligible = |rt: &Rt| {
        let mut slots: Vec<_> = (0..rt.p.len()).filter(|&i| !rt.out[i]).collect();
        slots.sort_by(|&i, &j| {
            let skill = |k: usize| rt.p[k].attrs.composure as u16 + rt.p[k].attrs.shooting as u16;
            skill(j).cmp(&skill(i)).then(rt.p[i].id.cmp(&rt.p[j].id))
        });
        slots
    };
    let mut aa = eligible(ra);
    let mut bb = eligible(rb);
    let n = aa.len().min(bb.len());
    assert!(n > 0, "shootout requires eligible players");
    // Reduce to equate. Keep the goalkeeper; exclude weakest outfield takers.
    let reduce = |v: &mut Vec<usize>, rt: &Rt| {
        while v.len() > n {
            let i = v.iter().rposition(|&i| !rt.is_gk(i)).unwrap_or(v.len() - 1);
            v.remove(i);
        }
    };
    reduce(&mut aa, ra);
    reduce(&mut bb, rb);
    let keeper = |rt: &Rt, v: &[usize]| {
        rt.gk_index().filter(|i| v.contains(i)).unwrap_or_else(|| {
            *v.iter()
                .max_by_key(|&&i| rt.p[i].attrs.goalkeeping)
                .unwrap()
        })
    };
    let ka = keeper(ra, &aa);
    let kb = keeper(rb, &bb);
    let first_a = rng.gen::<bool>();
    let mut out = Shootout {
        score_a: 0,
        score_b: 0,
        kicks: Vec::new(),
    };
    let mut taken = [0usize; 2];
    loop {
        let side_a = if out.kicks.len() % 2 == 0 {
            first_a
        } else {
            !first_a
        };
        let (rt, slots, opp, gk, idx) = if side_a {
            (ra, &aa, rb, kb, 0)
        } else {
            (rb, &bb, ra, ka, 1)
        };
        let slot = slots[taken[idx] % n];
        let p = &rt.p[slot];
        let skill = 0.65 * p.attrs.shooting as f32 + 0.35 * p.attrs.composure as f32;
        let chance = (0.76 + (skill - 75.0) / 500.0
            - (opp.p[gk].attrs.goalkeeping as f32 - 75.0) / 1000.0
            - rt.fat[slot] * 0.015)
            .clamp(0.55, 0.90);
        let scored = rng.gen::<f32>() < chance;
        taken[idx] += 1;
        if scored {
            if side_a {
                out.score_a += 1;
            } else {
                out.score_b += 1;
            }
        }
        out.kicks.push(ShootoutKick {
            side_a,
            taker: p.id,
            keeper: opp.p[gk].id,
            scored,
        });
        let remaining_a = 5usize.saturating_sub(taken[0]);
        let remaining_b = 5usize.saturating_sub(taken[1]);
        let decided = if taken[0] <= 5 && taken[1] <= 5 {
            out.score_a as usize > out.score_b as usize + remaining_b
                || out.score_b as usize > out.score_a as usize + remaining_a
        } else {
            taken[0] == taken[1] && out.score_a != out.score_b
        };
        if decided {
            return out;
        }
    }
}

/// Track 4: stoppage time, derived from what the match actually consumed —
/// fouls, injuries, subs. 2..8 minutes.
fn added_minutes(ra: &Rt, rb: &Rt, rng: &mut impl Rng) -> u8 {
    let lines = || {
        ra.st
            .iter()
            .chain(&ra.departed)
            .chain(&rb.st)
            .chain(&rb.departed)
    };
    let fouls: u16 = lines().map(|s| s.fouls as u16).sum();
    let injuries: u16 = lines().filter(|s| s.injury_days > 0).count() as u16;
    let subs = ra.subs_made as u16 + rb.subs_made as u16;
    let base = 2u16 + rng.gen_range(0..3);
    let from_events = (fouls / 8) + injuries + (subs / 2);
    (base + from_events.min(4)) as u8
}

/// Track 4: AI substitutions at a natural break. A real manager's mix of
/// reasons, each emergent from the match state — never a fixed script:
///   1. stamina: the 60'-80' glycogen cliff; planned rotations mean a side
///      typically uses 3 of its 5 windows, with the fourth and fifth for the
///      special cases below;
///   2. injury-risk management: accumulated load × fragility is a risk the
///      manager weighs against how crucial the man is RIGHT NOW — a
///      game-deciding star stays on at the manager's risk, a squad player
///      comes off; a comfortable lead lets the manager protect everyone;
///   3. a bad day: poor inherent form with nothing happening gets hooked
///      SOMETIMES (never habitually — a random gate, like real hooks);
///   4. a yellow card: the booked man walks a tightrope after the hour and
///      is sometimes taken off before the second booking arrives;
///   5. tactics: chasing a deficit after 60' brings attackers on, protecting
///      a lead after 70' brings legs and defenders on;
///   6. cover: a man short (red card / first-half injury) raids the bench
///      immediately, regardless of the minute.
fn maybe_substitute(
    rt: &mut Rt,
    minute: u8,
    _ment: i8,
    gd: i32,
    events: &mut Vec<Event>,
    rng: &mut impl Rng,
) {
    if rt.subs_made >= rt.substitute_limit || rt.bench.is_empty() {
        return;
    }
    // Cover ignores the clock: a first-half red card gets plugged right away.
    let injured_slot =
        (0..rt.p.len()).find(|&i| rt.out[i] && rt.st[i].injury_days > 0 && !rt.st[i].sent_off);
    let covering = rt.subs_pending_cover || injured_slot.is_some();
    if minute < 52 && !covering {
        return;
    }

    let chasing = gd < 0 && minute >= 60;
    let protecting = gd > 0 && minute >= 70;
    let comfortable = gd >= 2;

    // Live quality bar: "crucial" is measured against the men on the pitch,
    // so a star in a modest XI is protected while the same man in a galáctico
    // side is one of several.
    let on_pitch: Vec<usize> = (0..rt.p.len())
        .filter(|&i| !rt.out[i] && !rt.is_gk(i))
        .collect();
    if on_pitch.is_empty() {
        return;
    }
    let avg_quality = on_pitch
        .iter()
        .map(|&i| rt.eff(i, &rt.passing) + rt.eff(i, &rt.dribble))
        .sum::<f32>()
        / on_pitch.len() as f32;

    // The rotation plan: with three windows from the hour mark, a normal
    // match lands on 3 subs; special triggers add the fourth and fifth.
    let planned_rotation = minute >= 58 && minute <= 86 && rt.subs_made < 3;

    // Outgoing: every trigger contributes to one take-off score per starter.
    let mut pick_out: Option<usize> = injured_slot;
    // Cover ignores the bar: a man short (red card / injury) is plugged at
    // the very next window no matter the minute; the most spent player in
    // the shorted area still makes way in the normal windows.
    let mut worst = if injured_slot.is_some() {
        f32::INFINITY // replace the injured man before considering tactical swaps
    } else if covering {
        -1.0f32
    } else {
        28.0f32
    };
    for &i in &on_pitch {
        let spent = rt.p[i].start_fatigue + rt.fat[i];
        let quality = rt.eff(i, &rt.passing) + rt.eff(i, &rt.dribble);
        let mut score = 0.0f32;
        // 1. Exhaustion: the main driver, weighing load by how deep into
        //    the match we are.
        score += (spent - 0.40).max(0.0) * 160.0 * (minute as f32 / 90.0);
        if planned_rotation {
            score += 18.0;
        }
        // 2. Injury risk: accumulated minutes × fragility (strength is
        //    robustness). The manager gambles only on men he needs.
        let fragility = 1.0 - rt.p[i].attrs.strength as f32 / 160.0;
        let risk = spent * (minute as f32 / 90.0) * fragility;
        score += risk * 70.0;
        let crucial = quality > avg_quality + 9.0 && !comfortable && minute < 82;
        if crucial {
            // He decides the match — the manager takes the risk and keeps
            // him out there (unless he is truly running on empty).
            score -= 48.0;
        }
        // 3. A bad day: inherent form off and nothing going for him.
        //    Gated randomly — an early hook is a sometimes decision, not a
        //    reflex, and only for genuinely bad days.
        if rt.p[i].form < 0.92 && rt.st[i].goals == 0 && minute >= 55 && rng.gen::<f32>() < 0.22 {
            score += 42.0;
        }
        // 4. One booking already: after the hour he is a red card waiting
        //    to happen (or to be baited). Defenders are rarely hooked for a
        //    card — a like-for-like replacement does not exist on most
        //    benches — so this is mostly an attacker/midfielder move.
        if rt.st[i].yellows >= 1
            && minute >= 60
            && line_of(rt.p[i].pos) >= 2
            && rng.gen::<f32>() < 0.5
        {
            score += 14.0;
        }
        // 5. Comfortable lead: stars and tired legs come off, the points
        //    are safe and next week exists.
        if comfortable && minute >= 72 && spent > 0.42 {
            score += 26.0;
        }
        // Chasing: a tiring defender or holding midfielder is the man to
        // sacrifice for fresh attacking legs.
        if chasing && spent > 0.38 {
            let out_line = line_of(rt.p[i].pos);
            if out_line <= 2 {
                score += 20.0;
            }
        }
        // Protecting a narrow lead: attackers doing defensive work they are
        // bad at come off for honest legs.
        if protecting && line_of(rt.p[i].pos) == 3 && rt.p[i].attrs.tackling < 40 {
            score += 16.0;
        }
        // Every manager is his own man: noise so decisions are not identical.
        score += rng.gen::<f32>() * 12.0;
        if score > worst {
            worst = score;
            pick_out = Some(i);
        }
    }
    let Some(out_i) = pick_out else {
        return;
    };

    // Incoming: best unused bench body for the situation — like-for-like by
    // default, a finisher when chasing, honest legs when protecting, anyone
    // when covering a shortage.
    let out_line = line_of(rt.p[out_i].pos);
    let mut best_in: Option<usize> = None;
    let mut best_fresh = -1.0f32;
    for (b, mp) in rt.bench.iter().enumerate() {
        if rt.bench_used[b] {
            continue;
        }
        let line = line_of(mp.pos);
        if (line == 0) != (out_line == 0) {
            continue; // keepers only replace keepers
        }
        let fits =
            line == out_line || (chasing && line >= 2) || (protecting && line <= 2) || covering;
        if !fits {
            continue;
        }
        // Freshest first; a like-for-line replacement gets a small edge so
        // the shape is not quietly dismantled.
        let fresh = 100.0 - mp.start_fatigue * 100.0 + if line == out_line { 8.0 } else { 0.0 };
        if fresh > best_fresh {
            best_fresh = fresh;
            best_in = Some(b);
        }
    }
    let Some(b) = best_in else {
        rt.subs_pending_cover = false;
        return;
    };

    // Execute the swap: the bench body takes the slot; his freshness resets
    // most of the slot's fatigue; the departed man's sheet is banked so his
    // minutes/goals survive in the merged final stats — and the minutes he
    // banked this match count as game time, so rotation keeps the squad's
    // minds quiet (bench players get real football, not a season of nothing).
    let incoming = rt.bench[b].clone();
    let incoming_id = incoming.id;
    rt.bench_used[b] = true;
    let mut dep = std::mem::take(&mut rt.st[out_i]);
    if !rt.out[out_i] {
        dep.minutes = minute
            .min(rt.match_minutes)
            .saturating_sub(rt.entry[out_i])
            .max(1);
    }
    rt.departed_pos.push(rt.p[out_i].pos);
    rt.departed.push(dep);
    // Both halves of the swap land on the match sheet.
    let departing_id = rt.departed.last().map(|d| d.id).unwrap_or(0);
    events.push(Event {
        minute,
        side_a: rt.side_a,
        kind: EventKind::SubOff,
        actor: departing_id,
        assist: Some(incoming_id),
    });
    rt.p[out_i] = incoming;
    rt.refresh_skills(out_i);
    rt.out[out_i] = false;
    // Fresh stats line for the incoming player — attributed to HIS id so a
    // sub who scores keeps the goal (the departed man's line is banked above).
    rt.st[out_i] = MatchStats {
        id: incoming_id,
        side_a: rt.side_a,
        started: false,
        minutes: 90,
        rating: 6.0,
        ..Default::default()
    };
    rt.fat[out_i] = 0.0; // start_fatigue already carries the incoming player's load
                         // The incoming man gets his own decay rate (a fresh body is not the
                         // departed man's fade profile).
    let h = (incoming_id as u32).wrapping_mul(2654435761) >> 16;
    rt.fat_rate[out_i] = 0.85 + (h % 40) as f32 / 100.0;
    rt.entry[out_i] = minute.min(rt.match_minutes);
    rt.subs_made += 1;
    rt.subs_pending_cover = false;
    rt.danger = rt.danger_man();
    rt.marker = rt.stopper();
    events.push(Event {
        minute,
        side_a: rt.side_a,
        kind: EventKind::SubOn,
        actor: incoming_id,
        assist: Some(departing_id),
    });
}

/// One attacking possession by `atk` against `def`. Progresses through three
/// attribute contests; a turnover ends it, reaching the box makes a shot.
#[allow(clippy::too_many_arguments)]
fn drive(
    atk: &mut Rt,
    def: &mut Rt,
    atk_ment: i8,
    def_ment: i8,
    minute: u8,
    atk_is_a: bool,
    shots: &mut u16,
    events: &mut Vec<Event>,
    rng: &mut impl Rng,
) {
    // A higher mentality means more direct, riskier progression (more end
    // product but easier to dispossess); the defending side's willingness to
    // press hard scales with how attacking *they* are.
    let direct = atk_ment as f32 * 1.1;
    let press = 1.5 + def_ment as f32 * 0.9;

    // Circulation: before the incisive play, the side recycles the ball with a
    // few safe passes. These complete at a high, passing-driven rate and are
    // pure retention — they don't end the possession — which pulls a team's
    // pass-completion into the real 72-92% band and its volume into the
    // hundreds, emergent from passing quality rather than a hard-coded 85%.
    let circ = 2 + (rng.gen::<f32>() * 3.0) as u32; // 2..=4 safe passes
    for _ in 0..circ {
        let Some(cp) = wpick(&atk.group(&atk.passing, 0.8, 1.1, 1.1, 0.4), rng) else {
            break;
        };
        let Some(cd2) = wpick(&def.group(&def.press, 1.0, 0.9, 0.4, 0.0), rng) else {
            break;
        };
        atk.st[cp].passes_att += 1;
        // Gentle dependence on passing vs the press: elite passers reach the
        // low 90s, poor ones the high 70s, as in real completion data.
        let p_keep = logistic((atk.eff(cp, &atk.passing) - def.eff(cd2, &def.press)) / 100.0 + 2.4)
            .clamp(0.6, 0.985);
        if rng.gen::<f32>() < p_keep {
            atk.st[cp].passes_cmp += 1;
        }
    }

    // Phase 1 — build-up. Participants are drawn from the deep zone: the shape
    // decides who receives out of defence (a back three's CBs, a pivot's DM).
    let Some(ba) = wpick(
        &atk.phase_group(&atk.passing, 0.7, 1.0, 1.0, 0.2, crate::tactics::BUILDUP_Y),
        rng,
    ) else {
        return;
    };
    let Some(bd) = wpick(
        &def.phase_group(
            &def.press,
            1.0,
            1.0,
            0.5,
            0.0,
            crate::tactics::PROGRESSION_Y,
        ),
        rng,
    ) else {
        return;
    };
    atk.st[ba].passes_att += 1;
    atk.st[ba].evidence.pressure_passes_att += 1;
    atk.add_fatigue(ba, 0.004);
    def.add_fatigue(bd, 0.005 + (press.max(0.0)) * 0.001);
    if rng.gen::<f32>()
        < contest(
            atk.eff(ba, &atk.passing),
            def.eff(bd, &def.press),
            7.5 - press,
        )
    {
        atk.st[ba].passes_cmp += 1;
        atk.st[ba].evidence.pressure_passes_cmp += 1;
        atk.st[ba].evidence.progression_passes += 1;
    } else {
        if credited(def.eff(bd, &def.press), rng) {
            def.st[bd].interceptions += 1;
        }
        return;
    }

    // Phase 2 — progression through midfield (pass or carry). The carrier is
    // the man the shape parks in the middle third; the challenger is the
    // defender whose zone he's entering.
    let Some(pa) = wpick(
        &atk.phase_group(
            &atk.passing,
            0.9,
            1.2,
            0.5,
            0.0,
            crate::tactics::PROGRESSION_Y,
        ),
        rng,
    ) else {
        return;
    };
    let Some(mut pd) = wpick(
        &def.phase_group(
            &def.defend,
            0.5,
            1.0,
            1.0,
            0.0,
            crate::tactics::PROGRESSION_Y,
        ),
        rng,
    ) else {
        return;
    };
    // Man-marking: the danger man gets no zonal duel — his shadow takes him
    // one-on-one instead of the picked defender, and all downstream credits,
    // fouls and turnovers follow the marker naturally. Shadowing tires him.
    // Execution depends on the defending manager: elite coaches' markers lock
    // on (full value), average ones get dragged out of shape — stopping stars
    // is coaching as much as personnel.
    let man_marked = Some(pa) == atk.danger && def.marker.map_or(false, |k| !def.out[k]);
    if man_marked {
        pd = def.marker.unwrap();
        def.add_fatigue(pd, 0.003);
    }
    let exec = 0.75 + 0.25 * ((def.quality - 0.82) / 0.38).clamp(0.0, 1.0);
    let pres = def.eff(pd, &def.defend) * if man_marked { exec } else { 1.0 };
    // Isolated duels resolve steeply on the raw gap (no help to hide behind);
    // zonal duels stay saturated.
    // Carry appetite is a pure skill ladder, independent of role and
    // position: the dribbling attribute decides who takes players on. A
    // 90-dribbling winger, a deep-lying #8 or even a ball-playing defender
    // with that control will beat men when the attribute says so; a
    // 60-dribbling striker never becomes a carrier just because his shirt
    // says "winger". Dribbling at or above a player's own passing means the
    // ball at feet is genuinely his best way forward, so he backs himself
    // often; below that he carries like a real footballer — occasionally
    // when the skill justifies it.
    let drib_skill = atk.eff(pa, &atk.dribble);
    // Raw skill bands (the attribute itself, not the fatigue-scaled
    // effective value, so a 90-dribbling veteran still dribbles like one):
    // the appetite is positional-blind, only the attribute decides.
    let raw_drib = atk.p[pa].attrs.dribbling as f32;
    let vs_passing = drib_skill - atk.eff(pa, &atk.passing);
    let carry = if vs_passing > 0.0 {
        rng.gen::<f32>() < 0.5
    } else if raw_drib >= 85.0 {
        rng.gen::<f32>() < 0.12
    } else {
        raw_drib >= 75.0 && vs_passing >= -4.0 && rng.gen::<f32>() < 0.06
    };
    // --- Track 3 physics: exposed flanks & the high line. -------------------
    // (a) A carrier operating in a wide channel the *opponent's shape* doesn't
    //     cover gets a real edge — a narrow diamond or back three concedes the
    //     touchline, so a winger or wing-back beats his man more often there.
    //     Bonus is geometric (uncovered width / 100), capped modestly.
    let flank_bonus = if carry {
        let cov = crate::tactics::flank_coverage(&def.shape, atk.slot[pa].x);
        if cov > 6 {
            (cov as f32 / 100.0 * 0.18).min(0.18)
        } else {
            0.0
        }
    } else {
        0.0
    };
    // (b) A through-ball in behind is a foot race the defending side invites by
    //     holding a high line: the higher the block, the more attacker's pace
    //     matters on the progression duel. Modelled as a bias added to the
    //     pass-carry contest when the carrier/runner is quicker than the marker.
    let pace_edge = (atk.eff(pa, &atk.dribble) - pres) / 100.0;
    let line_bonus = (def.def_line as f32 - 50.0) / 50.0 * pace_edge.clamp(0.0, 0.5);
    let shape_bias = (flank_bonus + line_bonus) * 20.0; // convert to contest bias points
    if carry {
        atk.st[pa].dribbles_att += 1;
        def.st[pd].evidence.take_on_challenges += 1;
        atk.add_fatigue(pa, 0.006);
        let p = if man_marked {
            contest_iso(atk.eff(pa, &atk.dribble), pres, direct + shape_bias)
        } else {
            contest(atk.eff(pa, &atk.dribble), pres, direct + shape_bias)
        };
        if rng.gen::<f32>() < p {
            atk.st[pa].dribbles_cmp += 1;
            atk.st[pa].evidence.progression_carries += 1;
            def.st[pd].evidence.dribbled_past += 1;
        } else {
            let fouls_before = def.st[pd].fouls;
            resolve_turnover(def, pd, atk, pa, minute, !atk_is_a, events, rng);
            if def.st[pd].fouls > fouls_before {
                def.st[pd].evidence.take_on_fouls += 1;
            } else {
                def.st[pd].evidence.duels_won += 1;
            }
            return;
        }
    } else {
        atk.st[pa].passes_att += 1;
        atk.st[pa].evidence.pressure_passes_att += 1;
        atk.add_fatigue(pa, 0.004);
        let p = if man_marked {
            contest_iso(atk.eff(pa, &atk.passing), pres, direct + shape_bias)
        } else {
            contest(atk.eff(pa, &atk.passing), pres, direct + shape_bias)
        };
        if rng.gen::<f32>() < p {
            atk.st[pa].passes_cmp += 1;
            atk.st[pa].evidence.pressure_passes_cmp += 1;
            atk.st[pa].evidence.progression_passes += 1;
        } else {
            resolve_turnover(def, pd, atk, pa, minute, !atk_is_a, events, rng);
            return;
        }
    }

    // Phase 3 — final third: a creator tries to unlock a set defence. Creation
    // is chiefly a midfield/wide job (playmakers, wingers, overlapping
    // full-backs), so those roles — not just the striker — rack up the key
    // passes, assists and big chances, exactly as real chance-creation charts.
    let Some(ca) = wpick(&atk.creator_candidates(), rng) else {
        return;
    };
    let Some(mut cd) = wpick(
        &def.phase_group(&def.defend, 0.3, 0.7, 1.2, 0.0, crate::tactics::BUILDUP_Y),
        rng,
    ) else {
        return;
    };
    atk.st[ca].passes_att += 1;
    atk.st[ca].evidence.pressure_passes_att += 1;
    atk.add_fatigue(ca, 0.005);
    // Numbers in the final third emerge from mentalities: a side pouring
    // forward (mentality +2 or more) overloads with extra runners, while a
    // deep-sitting side (mentality -1 or less) doubles up — the covering
    // defender helps, so it is genuinely one-vs-two, not a flat constant.
    let mut extra_man = 0.0;
    if atk_ment >= 2 {
        extra_man += 4.0;
    }
    // Man-marking: the danger man gets no zonal duel here either — his shadow
    // takes him one-on-one, isolated from help. Against a deep block he must
    // then beat the covering defender too: two clean wins to unlock, which is
    // why parked buses with elite stoppers strangle even 99-rated monsters
    // while weak markers get skinned twice.
    let man_marked = Some(ca) == atk.danger && def.marker.map_or(false, |k| !def.out[k]);
    if man_marked {
        cd = def.marker.unwrap();
        def.add_fatigue(cd, 0.003);
    }
    let mut resistance = def.eff(cd, &def.defend);
    if def_ment <= -1 {
        let cover = (0..def.p.len())
            .filter(|&i| i != cd && !def.out[i])
            .map(|i| def.eff(i, &def.defend))
            .fold(0.0f32, f32::max);
        // Cover helps, but a second man never doubles the duel — overloaded
        // defenses still concede, just less often.
        resistance = resistance.max(cover * 0.82);
    }
    let beaten = if man_marked {
        // Isolated against his shadow: no zonal help, no cover blended in.
        // Execution scales with the defending manager's quality.
        let exec = 0.75 + 0.25 * ((def.quality - 0.82) / 0.38).clamp(0.0, 1.0);
        let p = contest_iso(
            atk.creative_eff(ca),
            def.eff(cd, &def.defend) * exec,
            direct - 1.0 + extra_man,
        );
        if rng.gen::<f32>() >= p {
            true
        } else if def_ment <= -1 {
            // Beat his man into a set wall: the cover steps out for a second
            // isolated duel. Two wins or no chance.
            let cover = (0..def.p.len())
                .filter(|&i| i != cd && !def.out[i])
                .map(|i| def.eff(i, &def.defend))
                .fold(0.0f32, f32::max);
            rng.gen::<f32>()
                >= contest_iso(
                    atk.creative_eff(ca),
                    cover.max(1.0),
                    direct - 1.0 + extra_man,
                )
        } else {
            false
        }
    } else {
        rng.gen::<f32>() >= contest(atk.creative_eff(ca), resistance, direct - 1.0 + extra_man)
    };
    if beaten {
        if credited(def.eff(cd, &def.defend), rng) {
            def.st[cd].interceptions += 1;
        }
        return;
    }
    // Beaten on the edge of the box, a physical defender may take the tactical
    // foul instead — his aggression against his composure decides, and the
    // victim's set-piece threat is born from a real duel, not a dice table.
    let intensity = wv(def.p[cd].attrs.tackling) * 0.6 + wv(def.p[cd].attrs.strength) * 0.4;
    let foul_p =
        logistic((intensity - wv(def.p[cd].attrs.composure) - 10.0) / 14.0).clamp(0.02, 0.22);
    if rng.gen::<f32>() < foul_p {
        def.st[cd].fouls += 1;
        // --- Track 4: cards. A booking emerges from the challenge: high-
        // intensity tackles (tackling × strength vs the fouler's composure)
        // risk a yellow; a cynical foul that denies a clear chance (the beaten
        // creator was through on goal, no one behind) is a straight red.
        // Rates are calibrated to a real league: La Liga 2025-26 ran ~4.4
        // yellows and ~0.1 reds per match, so most fouls stay unpunished but
        // bookings are an every-match occurrence.
        let card_p =
            logistic((intensity - wv(def.p[cd].attrs.composure) - 24.0) / 12.0).clamp(0.03, 0.45);
        let yell_p = (card_p * 5.5).min(0.85);
        let beaten_man_through = atk.p[ca].pos == Position::FWD
            || (atk.st[ca].big_chances_missed + atk.st[ca].big_chances_created) > 0;
        let last_man = def.p.iter().filter(|p| p.pos == Position::DEF).count() <= 2
            && def.p[cd].pos != Position::GK;
        let roll = rng.gen::<f32>();
        // Team discipline caps, the way real matches flow: a side that has
        // already collected five bookings (or a red) is managed by the
        // referee for the rest of the game — the whistle goes in the pocket,
        // so a side being overrun does not quietly collect two or three reds
        // and hand the match away.
        let team_yellows: u16 = def.st.iter().map(|s| s.yellows as u16).sum();
        let team_reds: u16 = def.st.iter().filter(|s| s.sent_off).count() as u16;
        let card_capped = team_yellows >= 5 || team_reds >= 1;
        if roll < yell_p && !card_capped {
            // This event is a booking for the recorded challenge. Credit the
            // same offender as the foul, never an unrelated teammate merely
            // to spread the card totals. Non-foul misconduct would require its
            // own event/reason; it is not simulated by this branch.
            let recipient = cd;
            // Referee management makes a second booking less certain, while
            // retaining a realistic red-card rate across a full season —
            // otherwise mismatched games (one side fouling all match, an
            // elite stopper shadowing a super-star) turn into red-card
            // parades and the disciplinarian's side quietly loses.
            let managed = def.st[recipient].yellows == 1 && rng.gen::<f32>() < 0.70;
            if !managed {
                def.st[recipient].yellows += 1;
                if def.st[recipient].yellows >= 2 {
                    // Second yellow: off he goes.
                    def.st[recipient].sent_off = true;
                    def.st[recipient].minutes = minute
                        .min(def.match_minutes)
                        .saturating_sub(def.entry[recipient])
                        .max(1);
                    def.out[recipient] = true;
                    def.subs_pending_cover = true;
                    events.push(Event {
                        minute,
                        side_a: !atk_is_a,
                        kind: EventKind::RedCard,
                        actor: def.st[recipient].id,
                        assist: None,
                    });
                    // Covering a man down tires the ten remaining teammates.
                    for j in 0..def.p.len() {
                        if !def.out[j] {
                            def.add_fatigue(j, 0.02);
                        }
                    }
                } else {
                    events.push(Event {
                        minute,
                        side_a: !atk_is_a,
                        kind: EventKind::YellowCard,
                        actor: def.st[recipient].id,
                        assist: None,
                    });
                }
            }
        } else if last_man
            && beaten_man_through
            && team_reds == 0
            && roll < yell_p + (1.0 - yell_p) * 0.10
        {
            // Denying a clear goal-scoring opportunity: straight red.
            def.st[cd].sent_off = true;
            def.st[cd].minutes = minute
                .min(def.match_minutes)
                .saturating_sub(def.entry[cd])
                .max(1);
            def.out[cd] = true;
            def.subs_pending_cover = true;
            events.push(Event {
                minute,
                side_a: !atk_is_a,
                kind: EventKind::RedCard,
                actor: def.st[cd].id,
                assist: None,
            });
            for j in 0..def.p.len() {
                if !def.out[j] {
                    def.add_fatigue(j, 0.02);
                }
            }
        }
        take_free_kick(atk, def, minute, atk_is_a, shots, events, rng);
        return;
    }
    atk.st[ca].passes_cmp += 1;
    atk.st[ca].evidence.pressure_passes_cmp += 1;
    atk.st[ca].evidence.progression_passes += 1;

    // Shot: whoever gets on the end of it. Forwards lead, but midfielders take
    // roughly their real share (~30% of team shots) and defenders chip in from
    // set pieces and distance — so one talisman takes ~22%, not ~60%, of his
    // side's shots. Conversion still rewards finishing, so the elite lead the
    // charts on merit, just never 70-goal merit.
    let Some(mut sh) = wpick(
        &atk.shoot_candidates(if def.marker.is_some() {
            atk.danger
        } else {
            None
        }),
        rng,
    ) else {
        return;
    };
    // Winning the penalty and taking it are different jobs. Keep the same
    // chance frequency, but assign the kick before crediting shots/xG/fatigue.
    let chance_roll = rng.gen::<f32>();
    let penalty = chance_roll < 0.01;
    if penalty {
        sh = penalty_taker(atk).unwrap_or(sh);
    }
    atk.st[sh].shots += 1;
    *shots += 1;
    // A player who keeps shooting tires from the effort: the fatigue cost of
    // each shot grows with how many he has already taken this match, so a
    // volume shooter's legs (and conversion) fade late — another brake on the
    // freak high-volume games that build 60-goal seasons.
    atk.add_fatigue(
        sh,
        0.006 + 0.0015 * (atk.st[sh].shots.min(14) as f32 - 1.0).max(0.0),
    );
    // A key pass is a pass that sets up a shot *for a team-mate*; a solo effort
    // (the creator shooting themselves) is not one, which keeps season key-pass
    // tallies in the real ~90-110 range instead of double-counting solo runs.

    // The marker follows the dangerous shooter, not only the creator of the
    // pass. Otherwise a star can evade his elite marker simply by receiving
    // from a teammate, and the marking attribute has almost no effect.
    let pressure = if Some(sh) == atk.danger {
        def.marker
            .filter(|&i| !def.out[i])
            .map(|i| def.eff(i, &def.defend).max(def.eff(cd, &def.defend)))
            .unwrap_or_else(|| def.eff(cd, &def.defend))
    } else {
        def.eff(cd, &def.defend)
    };
    let quality = atk.eff(sh, &atk.finish);

    // Chance TYPE sets the xG spread — most efforts are speculative, a few are
    // gilt-edged — the way real shot maps look. WHAT kind of chance emerges
    // from the creative duel just won: a dominant playmaker facing a weak
    // defense carves clear-cut openings, while a set elite defense concedes
    // only half-chances. The shooter's finishing then nudges the quality.
    // Elite movement/finishing also bends the chance type itself: a 99-rated
    // finisher does not merely finish half-chances better — he manufactures
    // a larger share of clean looks than a league-average forward would.
    let create_gap = atk.creative_eff(ca) - def.eff(cd, &def.defend);
    // The shooter's own quality bends the chance type too: an elite finisher
    // (and the movement that creates his space) turns half-chances into clean
    // looks — this is why a real 99-rated striker outscores the xG sheet.
    // Pressure still rules: against an elite stopper the term collapses.
    let opportunity_gap = create_gap + (quality - pressure) * 0.30;
    // A creative mismatch improves open-play looks; it must not manufacture
    // penalties by shifting a uniform roll below the penalty threshold. The
    // old shifted/clamped roll made up to 16% of all shots penalty-sized.
    if penalty {
        atk.st[sh].penalties += 1;
    } else if ca != sh {
        atk.st[ca].key_passes += 1;
    }
    // Box finishers attack central space; a holder or centre-back's open-play
    // attempt is more often distant. Change the mix, not post-hoc conversion.
    let box_intent = match atk.p[sh].role {
        Role::Poacher | Role::TargetMan => 0.08,
        Role::InsideForward | Role::ShadowStriker => 0.05,
        Role::FalseNine => 0.02 + 0.03 * scoring_creator(&atk.p[sh].attrs),
        Role::AdvancedPlaymaker => 0.05 * scoring_creator(&atk.p[sh].attrs),
        Role::Winger => 0.0,
        Role::BoxToBox | Role::WingBack => -0.04,
        _ => -0.08,
    };
    let roll = ((chance_roll - 0.01) / 0.99 - mismatch_chance_shift(opportunity_gap) - box_intent)
        .clamp(0.0, 0.999);
    let base = if penalty {
        0.76
    } else if roll < 0.08 {
        rng.gen_range(0.30..0.55) // clear-cut
    } else if roll < 0.34 {
        rng.gen_range(0.12..0.24) // decent look
    } else {
        rng.gen_range(0.02..0.09) // speculative / long shot
    };
    let edge = ((quality - pressure) / 115.0).clamp(-0.45, 0.75);
    let chance_quality = (base * (1.0 + edge)).clamp(0.02, 0.95);
    // Report the goal probability for an average finisher/keeper, rather than
    // a pre-save chance weight that systematically exceeds actual conversion.
    // The neutral keeper and 3-star weak foot use the same model as execution.
    let average_keeper_factor = 1.0 - logistic(27.0 / 53.0) * 0.35;
    let weak_probability = if matches!(atk.p[sh].role, Role::Winger | Role::InsideForward) {
        0.50
    } else {
        0.25
    };
    let average_foot_factor = 1.0 - weak_probability * (1.0 - (0.55 + 0.09 * 3.0));
    let xg = if penalty {
        base
    } else {
        chance_quality * average_keeper_factor * average_foot_factor
    };
    atk.st[sh].xg += xg;
    if ca != sh && !penalty {
        atk.st[ca].evidence.xa += xg;
    }
    let big = xg >= 0.30;

    // The creator of the chance: the man who played the killer ball, or the
    // shooter themselves if it was a solo effort.
    let assister = if ca != sh && !penalty { Some(ca) } else { None };
    let creator = assister.unwrap_or(sh);
    if big && !penalty {
        atk.st[creator].big_chances_created += 1;
    }

    let on_target;
    // xG *is* the chance quality; a good keeper saves a slice. On top of that,
    // *finishing quality* decides conversion: an elite finisher (Haaland-tier)
    // buries chances a journeyman fluffs, so the golden boot goes to the best
    // strikers on the best teams, not a mid-table forward who happens to be his
    // club's focal point. Centred so a league-average forward is neutral.
    let gk_save = def.gk_index().map(|g| def.eff(g, &def.gk)).unwrap_or(70.0);
    // Shot quality already contains marking pressure and tired movement. The
    // old .26 cap clipped a .40-xG chance to .26, then penalised volume again:
    // better chance supply paradoxically produced sustained underfinishing.
    // Preserve the chance distribution; execution adds ball-striking skill and
    // a small residual fatigue/keeper adjustment, never a player-name target.
    let raw = open_play_execution(
        chance_quality * average_keeper_factor,
        atk.finish[sh],
        quality,
        gk_save,
    );
    let mut scored_p = if penalty {
        // Spot kicks do not face open-play pressure or a forced weak foot.
        (base + (quality - 79.0) / 500.0 - (gk_save - 79.0) / 1000.0).clamp(0.60, 0.90)
    } else {
        raw
    };
    let mut reference_p = if penalty {
        (base + (quality - 79.0) / 500.0 - (75.0 - 79.0) / 1000.0).clamp(0.60, 0.90)
    } else {
        open_play_execution(
            chance_quality * average_keeper_factor,
            atk.finish[sh],
            quality,
            75.0,
        )
    };
    // Weak-foot approximation: a shot is taken on the weak foot when the shooter
    // is a winger/inside-forward cutting inside, or randomly ~25% of shots
    // otherwise. Conversion is scaled by (0.55 + 0.09*weak_foot).
    let weak_shot = !penalty && rng.gen::<f32>() < weak_probability;
    if weak_shot {
        let wf = atk.p[sh].weak_foot.clamp(1, 5) as f32;
        if wf == 0.0 {
            // unknown -> treat as 3
        }
        let factor = if atk.p[sh].weak_foot == 0 {
            0.55 + 0.09 * 3.0
        } else {
            0.55 + 0.09 * wf
        };
        scored_p *= factor;
        reference_p *= factor;
    }
    let scored = rng.gen::<f32>() < scored_p;
    atk.st[sh].shot_execution[usize::from(penalty)].record(xg, scored_p, scored);
    if scored {
        on_target = true;
    } else {
        // Only a save is on target here. Blocked/wide efforts must not inflate
        // both the keeper's saves and the team's shots on target. Better looks
        // are still more likely to make the keeper work when they do not score.
        on_target = rng.gen::<f32>() < (0.20 + 0.20 * xg);
    }
    if penalty && !scored {
        events.push(Event {
            minute,
            side_a: atk_is_a,
            kind: EventKind::PenaltyMiss,
            actor: atk.st[sh].id,
            assist: None,
        });
    }
    if on_target {
        atk.st[sh].shots_on_target += 1;
        record_keeper_exposure(def, scored, reference_p, scored_p, 0.20 + 0.20 * xg);
        // An on-target shot that isn't scored was kept out — credit the keeper,
        // and nearly half the time it is pushed behind for a corner.
        if !scored {
            if let Some(g) = def.gk_index() {
                def.st[g].saves += 1;
            }
            if !penalty && rng.gen::<f32>() < 0.60 {
                take_corner(atk, def, minute, atk_is_a, shots, events, rng);
            }
        }
    } else if !scored && !penalty && rng.gen::<f32>() < 0.44 {
        // Blocked behind — corner.
        let blocker = if Some(sh) == atk.danger {
            def.marker
                .filter(|&i| !def.out[i] && def.eff(i, &def.defend) > def.eff(cd, &def.defend))
                .unwrap_or(cd)
        } else {
            cd
        };
        def.st[blocker].evidence.blocks += 1;
        take_corner(atk, def, minute, atk_is_a, shots, events, rng);
    }
    if scored {
        atk.st[sh].goals += 1;
        atk.goals += 1;
        if let Some(aidx) = assister {
            atk.st[aidx].assists += 1;
        }
        events.push(Event {
            minute,
            side_a: atk_is_a,
            kind: if penalty {
                EventKind::Penalty
            } else {
                EventKind::Goal
            },
            actor: atk.st[sh].id,
            assist: assister.map(|i| atk.st[i].id),
        });
    } else if big {
        atk.st[sh].big_chances_missed += 1;
    }
}

/// Account for a keeper's actual on-target workload without another RNG draw.
/// P(goal | on target) = P(goal) / (P(goal) + P(save)). The numerator uses a
/// reference keeper; the denominator is this shot's simulated target process.
/// This is not measured post-shot placement or a FotMob-compatible xGOT model.
fn record_keeper_exposure(
    def: &mut Rt,
    scored: bool,
    reference_p: f32,
    scoring_p: f32,
    save_on_miss: f32,
) {
    if let Some(g) = def.gk_index() {
        let e = &mut def.st[g].evidence;
        e.shots_faced += 1;
        e.goals_conceded += u32::from(scored);
        let target_p = scoring_p + (1.0 - scoring_p) * save_on_miss;
        e.model_goal_threat += (reference_p / target_p.max(0.0001)).clamp(0.0, 1.0);
    }
}

/// A dead-ball delivery (corner or free-kick cross): the taker's delivery finds
/// the best header of the ball against the best marker and the keeper. Aerial
/// monsters decide these — heading × strength on both sides, nothing else.
#[allow(clippy::too_many_arguments)]
fn header_attempt(
    atk: &mut Rt,
    def: &mut Rt,
    taker: usize,
    minute: u8,
    atk_is_a: bool,
    shots: &mut u16,
    events: &mut Vec<Event>,
    rng: &mut impl Rng,
) {
    // The delivery looks for a goal threat in the box — not only the tallest
    // man. Aerial ability leads, but a sharp finisher who gambles on the
    // half-chance competes too (near-post flicks, volleys off a cross), so
    // set-piece goals spread across complete forwards and poachers instead of
    // piling onto one 6'4" target man. Blend heading with finishing.
    let hq = |rt: &Rt, i: usize| rt.eff(i, &rt.aerial) * 0.55 + rt.eff(i, &rt.finish) * 0.45;
    let cands: Vec<(usize, f32)> = (0..atk.p.len())
        .filter(|&i| i != taker && !atk.out[i] && !atk.is_gk(i))
        .map(|i| (i, hq(atk, i) * atk.pos_w(i, 1.2, 0.8, 0.7, 0.0)))
        .collect();
    let Some(target) = wpick(&cands, rng) else {
        return;
    };
    let marker = (0..def.p.len())
        .filter(|&i| !def.out[i] && !def.is_gk(i))
        .map(|i| {
            (
                i,
                def.eff(i, &def.aerial) * def.pos_w(i, 0.3, 0.6, 1.2, 0.0),
            )
        })
        .max_by(|a, b| a.1.total_cmp(&b.1));
    let mark = marker.map(|(_, strength)| strength).unwrap_or(0.0);
    let keeper = def.gk_index().map(|g| def.eff(g, &def.gk)).unwrap_or(70.0);
    let mut threat = hq(atk, target);
    if traits::has(&atk.p[target].traits, Trait::Acrobatic) {
        threat *= 1.03;
    }
    atk.st[taker].passes_att += 1;
    atk.add_fatigue(taker, 0.003);
    // A delivery must reach an attacker before there can be an attempt. The
    // defending side has more bodies in the box; a 50/50 header contest alone
    // incorrectly turns about half of all corners into shots. Delivery quality
    // and the aerial duel both matter, without crediting a cleared cross as a
    // completed pass or a shot.
    let delivery = ((atk.creative_eff(taker) - mark) * 0.15).clamp(-10.0, 10.0);
    atk.st[target].evidence.aerial_contests += 1;
    // This duel uses the dominant defending participant already selected by
    // the model. Do not award a centre-back a keeper's claimed delivery.
    let marker_defends = mark >= keeper * 0.75;
    if marker_defends {
        if let Some((i, _)) = marker {
            def.st[i].evidence.aerial_contests += 1;
        }
    }
    if rng.gen::<f32>() >= contest(threat, mark.max(keeper * 0.75), -32.0 + delivery) {
        if marker_defends {
            if let Some((i, _)) = marker {
                def.st[i].evidence.aerial_won += 1;
                def.st[i].evidence.clearances += 1;
            }
        }
        return; // dealt with — keeper claims or the marker wins it
    }
    atk.st[target].evidence.aerial_won += 1;
    atk.st[taker].passes_cmp += 1;
    // A won header: on target or not, then the keeper.
    atk.st[target].shots += 1;
    *shots += 1;
    atk.st[taker].key_passes += 1;
    let xg = (0.085 * (1.0 + (threat - mark) / 100.0)).clamp(0.04, 0.24);
    let gk_stop = logistic((keeper - threat + 10.0) / 40.0);
    atk.st[target].xg += xg * (1.0 - logistic(10.0 / 40.0) * 0.3);
    atk.st[taker].evidence.xa += xg * (1.0 - logistic(10.0 / 40.0) * 0.3);
    let scoring_p = xg * (1.0 - gk_stop * 0.3);
    let scored = rng.gen::<f32>() < scoring_p;
    atk.st[target].shot_execution[2].record(
        xg * (1.0 - logistic(10.0 / 40.0) * 0.3),
        scoring_p,
        scored,
    );
    let on_target = scored || rng.gen::<f32>() < 0.28;
    if on_target {
        atk.st[target].shots_on_target += 1;
        record_keeper_exposure(
            def,
            scored,
            xg * (1.0 - logistic((75.0 - threat + 10.0) / 40.0) * 0.3),
            scoring_p,
            0.28,
        );
        if !scored {
            if let Some(g) = def.gk_index() {
                def.st[g].saves += 1;
            }
        }
    }
    if scored {
        atk.st[target].goals += 1;
        atk.goals += 1;
        atk.sp_goals += 1;
        atk.st[taker].assists += 1;
        events.push(Event {
            minute,
            side_a: atk_is_a,
            kind: EventKind::SetPiece,
            actor: atk.st[target].id,
            assist: Some(atk.st[taker].id),
        });
    }
}

/// A corner: the best crossing midfielder delivers, the corner is counted, and
/// the header decides it. No recycled corners — it is scored or cleared.
fn take_corner(
    atk: &mut Rt,
    def: &mut Rt,
    minute: u8,
    atk_is_a: bool,
    shots: &mut u16,
    events: &mut Vec<Event>,
    rng: &mut impl Rng,
) {
    let Some(taker) = corner_taker(atk) else {
        return;
    };
    atk.corners_won += 1;
    header_attempt(atk, def, taker, minute, atk_is_a, shots, events, rng);
}

/// A dangerous free kick on the edge of the box: a genuine striker of the ball
/// (shooting 78+) goes direct; otherwise the taker crosses and it becomes an
/// aerial contest like a corner.
#[allow(clippy::too_many_arguments)]
fn take_free_kick(
    atk: &mut Rt,
    def: &mut Rt,
    minute: u8,
    atk_is_a: bool,
    shots: &mut u16,
    events: &mut Vec<Event>,
    rng: &mut impl Rng,
) {
    let Some(taker) = free_kick_taker(atk) else {
        return;
    };
    if atk.p[taker].attrs.shooting >= 78 {
        // Direct: beating wall and keeper from distance is hard — conversion
        // sits where real direct free kicks do (one in fifteen-ish).
        atk.st[taker].shots += 1;
        *shots += 1;
        atk.add_fatigue(taker, 0.004);
        let fk = wv(atk.p[taker].attrs.shooting) * 0.5
            + wv(atk.p[taker].attrs.passing) * 0.3
            + wv(atk.p[taker].attrs.composure) * 0.2;
        let keeper = def.gk_index().map(|g| def.eff(g, &def.gk)).unwrap_or(70.0);
        let xg = (0.05 + (fk - 70.0) / 500.0).clamp(0.03, 0.12);
        let gk_stop = logistic((keeper - fk + 12.0) / 30.0);
        atk.st[taker].xg += xg * (1.0 - logistic(12.0 / 30.0) * 0.4);
        let scoring_p = xg * (1.0 - gk_stop * 0.4);
        let scored = rng.gen::<f32>() < scoring_p;
        atk.st[taker].shot_execution[3].record(
            xg * (1.0 - logistic(12.0 / 30.0) * 0.4),
            scoring_p,
            scored,
        );
        let on_target = scored || rng.gen::<f32>() < 0.28;
        if on_target {
            atk.st[taker].shots_on_target += 1;
            record_keeper_exposure(
                def,
                scored,
                xg * (1.0 - logistic((75.0 - fk + 12.0) / 30.0) * 0.4),
                scoring_p,
                0.28,
            );
            if !scored {
                if let Some(g) = def.gk_index() {
                    def.st[g].saves += 1;
                }
                // Pushed behind — corner.
                if rng.gen::<f32>() < 0.40 {
                    take_corner(atk, def, minute, atk_is_a, shots, events, rng);
                }
            }
        }
        if scored {
            atk.st[taker].goals += 1;
            atk.goals += 1;
            atk.sp_goals += 1;
            events.push(Event {
                minute,
                side_a: atk_is_a,
                kind: EventKind::SetPiece,
                actor: atk.st[taker].id,
                assist: None,
            });
        }
    } else {
        header_attempt(atk, def, taker, minute, atk_is_a, shots, events, rng);
    }
}

/// A dispossession in midfield: the defender may go through the man. If the
/// challenge is heavy, the injury roll is decided by the victim's robustness
/// and how gassed they are — not a fixed chance.
fn resolve_turnover(
    def: &mut Rt,
    pd: usize,
    atk: &mut Rt,
    victim: usize,
    minute: u8,
    def_is_a: bool,
    events: &mut Vec<Event>,
    rng: &mut impl Rng,
) {
    // A dispossession in a duel is usually a genuine tackle; a strong ball-
    // winner claims most of them, so an elite destroyer (Kanté-tier) racks up
    // 100+ tackles a season while a weak presser wins few.
    let tackle_p =
        (0.45 + logistic((def.eff(pd, &def.defend) - 70.0) / 30.0) * 0.4).clamp(0.35, 0.85);
    if rng.gen::<f32>() < tackle_p {
        def.st[pd].tackles += 1;
    }
    // Aggression of the challenge from the tackler's physical profile.
    let intensity = wv(def.p[pd].attrs.tackling) * 0.6 + wv(def.p[pd].attrs.strength) * 0.4;
    let control = wv(def.p[pd].attrs.composure);
    let heavy_foul_p = logistic((intensity - control - 18.0) / 16.0).clamp(0.02, 0.5);
    // Trips, holds and late contact also stop midfield duels without a heavy
    // challenge or automatic booking. Previously only the heavy-contact roll
    // counted, leaving league foul rates materially below the FotMob reference.
    let roll = rng.gen::<f32>();
    if roll >= (heavy_foul_p + 0.08).min(0.58) {
        return;
    }
    def.st[pd].fouls += 1;
    if roll >= heavy_foul_p {
        return; // ordinary infringement, not an additional injury opportunity
    }
    // Injury: victim robustness (strength + stamina) vs the challenge, worsened
    // by how tired the victim already is. Every term is the players'. A single
    // hard foul rarely injures a fresh, robust player; a spent, slight one is
    // far more exposed.
    let victim_fat = (atk.p[victim].start_fatigue + atk.fat[victim]).min(1.0);
    let robust = wv(atk.p[victim].attrs.strength) * 0.5 + wv(atk.p[victim].attrs.stamina) * 0.5;
    let inj_p = injury_chance(intensity, robust, victim_fat);
    if rng.gen::<f32>() < inj_p {
        // Severity scales with the mismatch; fitter players shrug off more.
        let sev = ((intensity - robust) * 0.12 + 6.0).clamp(3.0, 40.0);
        let days = (sev + rng.gen::<f32>() * sev) as u16;
        atk.st[victim].injury_days = days;
        atk.out[victim] = true;
        atk.st[victim].minutes = minute
            .min(atk.match_minutes)
            .saturating_sub(atk.entry[victim])
            .max(1);
        atk.subs_pending_cover = true;
        events.push(Event {
            minute,
            side_a: !def_is_a,
            kind: EventKind::Injury,
            actor: atk.st[victim].id,
            assist: None,
        });
    }
}

/// Turn a match line into a 1-10 rating from what the player actually did.
/// Attackers are rewarded for end product, midfielders for control and
/// creation, defenders for duels and clean sheets — so a poacher who scores and
/// a playmaker who creates and a centre-back who keeps a clean sheet can all
/// rate highly in the same match, as in reality.
/// Final match rating from the stat line, scored by position: keepers and
/// defenders live and die by clean sheets and saves, everyone else by their
/// end product. Applied to the men still on the pitch AND to the banked
/// lines of everyone subbed off — a two-goal striker hooked on 81' keeps the
/// rating his football earned, he does not freeze at the 6.0 he started with.
fn finalize_ratings(rt: &mut Rt, conceded: u8) {
    let clean = conceded == 0;
    // Count regulation minutes, as in season appearance statistics. Departed,
    // injured and sent-off players retain the minutes banked at their exit.
    for i in 0..rt.p.len() {
        if !rt.out[i] {
            rt.st[i].minutes = rt.match_minutes.saturating_sub(rt.entry[i]).max(1);
        }
    }
    for i in 0..rt.p.len() {
        let pos = rt.p[i].pos;
        let (r, cs) = rating_for(&rt.st[i], pos, clean, conceded);
        rt.st[i].rating = r;
        rt.st[i].clean_sheet = cs;
    }
    for k in 0..rt.departed.len() {
        let pos = rt.departed_pos[k];
        let (r, cs) = rating_for(&rt.departed[k], pos, clean, conceded);
        rt.departed[k].rating = r;
        rt.departed[k].clean_sheet = cs;
    }
}

/// One player's rating and clean-sheet flag from his line and position.
fn rating_for(s: &MatchStats, pos: Position, clean: bool, conceded: u8) -> (f32, bool) {
    let is_def = matches!(pos, Position::DEF | Position::GK);
    let is_gk = pos == Position::GK;
    let mut r = 6.0f32;
    r += s.passes_cmp as f32 * 0.006;
    r += s.dribbles_cmp as f32 * 0.08;
    r += s.key_passes as f32 * 0.16;
    r += s.shots_on_target as f32 * 0.10;
    r += s.goals as f32 * 1.10;
    r += s.assists as f32 * 0.80;
    r += s.big_chances_created as f32 * 0.12;
    r += s.saves as f32 * 0.14; // shot-stopping is a keeper's end product
    let tackle_w = if is_def { 0.16 } else { 0.09 };
    r += s.tackles as f32 * tackle_w;
    r += s.interceptions as f32 * (tackle_w * 0.8);
    r -= (s.passes_att.saturating_sub(s.passes_cmp)) as f32 * 0.010;
    r -= (s.dribbles_att.saturating_sub(s.dribbles_cmp)) as f32 * 0.05;
    r -= s.fouls as f32 * 0.08;
    r -= s.big_chances_missed as f32 * 0.10;
    // Role work matters to match assessment as well as the annual ballot.
    // Passing phases and set-piece aerials are simulation events, not invented
    // distance/pressure tracking, and no raw attribute is a performance bonus.
    if pos == Position::MID {
        r += s.evidence.progression_passes as f32 * 0.012;
        r += s.evidence.progression_carries as f32 * 0.025;
    } else if pos == Position::DEF {
        r += s.evidence.aerial_won as f32 * 0.035;
        r += s.evidence.blocks as f32 * 0.06;
        r += s.evidence.duels_won as f32 * 0.12;
        r -= s.evidence.dribbled_past as f32 * 0.06;
    } else if is_gk && s.evidence.shots_faced > 0 {
        r += s.evidence.goals_prevented().clamp(-2.0, 2.0) * 0.22;
    }
    let mut clean_sheet = false;
    if is_def {
        clean_sheet = clean && s.minutes >= 60;
        if clean_sheet {
            r += if is_gk { 0.7 } else { 0.4 };
        } else {
            r -= conceded as f32 * (if is_gk { 0.12 } else { 0.05 });
        }
    }
    (r.clamp(4.0, 10.0), clean_sheet)
}

#[cfg(test)]
mod tests {
    #[test]
    fn execution_preserves_clear_chances_and_rewards_skill_not_names() {
        use super::open_play_execution;
        assert!(open_play_execution(0.40, 94.0, 87.0, 82.0) > 0.40);
        assert!(
            open_play_execution(0.40, 94.0, 87.0, 82.0)
                > open_play_execution(0.40, 75.0, 70.0, 82.0)
        );
        assert!(
            open_play_execution(0.40, 94.0, 87.0, 90.0)
                < open_play_execution(0.40, 94.0, 87.0, 70.0)
        );
        let neutral = open_play_execution(0.15, 75.0, 75.0, 75.0);
        assert!((neutral - 0.15).abs() < 0.00001);
        let ratio = open_play_execution(0.15, 94.0, 87.0, 82.0) / 0.15;
        assert!(
            (1.04..1.08).contains(&ratio),
            "elite conditional conversion ratio {ratio}"
        );
    }

    use super::*;
    use rand_pcg::Pcg64Mcg;

    fn base_attrs(v: u8) -> Attributes {
        Attributes {
            pace: v,
            shooting: v,
            passing: v,
            dribbling: v,
            tackling: v,
            heading: v,
            strength: v,
            stamina: v,
            vision: v,
            composure: v,
            goalkeeping: v,
            first_touch: v,
        }
    }

    fn mp(id: usize, pos: Position, role: Role, v: u8) -> MatchPlayer {
        MatchPlayer {
            id,
            pos,
            role,
            attrs: base_attrs(v),
            start_fatigue: 0.0,
            form: 1.0,
            traits: Vec::new(),
            weak_foot: 3,
            foot: Foot::Right,
        }
    }

    /// A balanced 4-3-3 of uniform quality `v`.
    fn team(base_id: usize, v: u8) -> Vec<MatchPlayer> {
        let mut t = vec![mp(base_id, Position::GK, Role::Goalkeeper, v)];
        for k in 0..4 {
            t.push(mp(base_id + 1 + k, Position::DEF, Role::CentralDefender, v));
        }
        for k in 0..3 {
            t.push(mp(base_id + 5 + k, Position::MID, Role::BoxToBox, v));
        }
        for k in 0..3 {
            t.push(mp(base_id + 8 + k, Position::FWD, Role::Poacher, v));
        }
        t
    }

    /// Broad discipline guard; the saved FotMob 2025/26 reference separately
    /// records team-match fouls and season yellow cards. It does not require
    /// a particular seeded fixture or player to match a real scoreline.
    #[test]
    fn discipline_rates_look_like_a_real_league() {
        let mut rng = Pcg64Mcg::new(7);
        let a = team(0, 72);
        let b = team(20, 68);
        let (mut ys, mut rs, mut n) = (0u32, 0u32, 0u32);
        for _ in 0..400 {
            let o = simulate(&side(&a), &side(&b), Venue::HomeA, (0, 0), &mut rng);
            for s in &o.stats {
                ys += s.yellows as u32;
                if s.sent_off {
                    rs += 1;
                }
            }
            n += 1;
        }
        let ypm = ys as f32 / n as f32;
        let rpm = rs as f32 / n as f32;
        assert!(
            (3.4..=5.6).contains(&ypm),
            "yellows per match {ypm:.2} outside the real band (La Liga ~4.4)"
        );
        assert!(
            (0.02..=0.22).contains(&rpm),
            "reds per match {rpm:.3} outside the real band (La Liga ~0.1)"
        );
    }

    fn side(players: &[MatchPlayer]) -> Side<'_> {
        Side {
            players,
            ambition: 1.0,
            quality: 1.0,
            threat: 1.0,
            shape: None,
            width: 50,
            defensive_line: 50,
            bench: &[],
            crowd: 1.0,
        }
    }

    fn expected_penalty_taker(
        players: &[MatchPlayer],
        events_before: &[Event],
        side_a: bool,
    ) -> usize {
        let mut rt = Rt::new(&side(players), side_a);
        for event in events_before.iter().filter(|e| e.side_a == side_a) {
            if matches!(event.kind, EventKind::RedCard | EventKind::Injury) {
                if let Some(i) = rt.p.iter().position(|p| p.id == event.actor) {
                    rt.out[i] = true;
                }
            }
        }
        rt.p[penalty_taker(&rt).expect("team has an eligible outfielder")].id
    }

    #[test]
    fn penalties_belong_to_the_available_specialist_not_the_random_shooter() {
        let mut a = team(0, 65);
        a[8].attrs.shooting = 95;
        a[8].attrs.composure = 95;
        let b = team(20, 65);
        let mut attempts = 0;
        for seed in 0..180 {
            let o = simulate(
                &side(&a),
                &side(&b),
                Venue::Neutral,
                (0, 0),
                &mut Pcg64Mcg::new(seed),
            );
            for (event_index, event) in o.events.iter().enumerate().filter(|(_, e)| {
                e.side_a && matches!(e.kind, EventKind::Penalty | EventKind::PenaltyMiss)
            }) {
                let taker = expected_penalty_taker(&a, &o.events[..event_index], true);
                assert_eq!(
                    event.actor, taker,
                    "seed {seed}: wrong player took the penalty"
                );
                attempts += 1;
            }
        }
        assert!(attempts > 10, "probe must exercise spot kicks");
    }

    #[test]
    fn dead_ball_jobs_follow_skills_and_fallback_when_specialists_are_unavailable() {
        let mut players = team(0, 65);
        players[8].attrs.shooting = 95;
        players[8].attrs.composure = 95;
        players[7].attrs.passing = 96;
        players[7].attrs.vision = 95;
        players[6].attrs.shooting = 94;
        players[6].attrs.passing = 93;
        players[6].attrs.composure = 94;
        let mut rt = Rt::new(&side(&players), true);
        assert_eq!(penalty_taker(&rt), Some(8));
        assert_eq!(corner_taker(&rt), Some(7));
        assert_eq!(free_kick_taker(&rt), Some(6));
        rt.out[8] = true;
        assert_ne!(penalty_taker(&rt), Some(8));
    }

    #[test]
    fn penalty_misses_name_the_correct_taker_and_reconcile_attempts() {
        let mut a = team(0, 65);
        a[8].attrs.shooting = 95;
        a[8].attrs.composure = 95;
        let b = team(20, 65);
        let mut misses = 0;
        for seed in 0..900 {
            let o = simulate(
                &side(&a),
                &side(&b),
                Venue::Neutral,
                (0, 0),
                &mut Pcg64Mcg::new(seed),
            );
            for side_a in [true, false] {
                let attempts: u32 = o
                    .stats
                    .iter()
                    .filter(|s| s.side_a == side_a)
                    .map(|s| s.penalties as u32)
                    .sum();
                let goals = o
                    .events
                    .iter()
                    .filter(|e| e.side_a == side_a && e.kind == EventKind::Penalty)
                    .count() as u32;
                let misses = o
                    .events
                    .iter()
                    .filter(|e| e.side_a == side_a && e.kind == EventKind::PenaltyMiss)
                    .count() as u32;
                assert_eq!(attempts, goals + misses);
            }
            for (event_index, e) in o
                .events
                .iter()
                .enumerate()
                .filter(|(_, e)| e.kind == EventKind::PenaltyMiss)
            {
                misses += 1;
                let players = if e.side_a { &a } else { &b };
                let taker = expected_penalty_taker(players, &o.events[..event_index], e.side_a);
                assert_eq!(e.actor, taker, "miss actor is not the active taker");
                assert!(o.stats.iter().find(|s| s.id == e.actor).unwrap().penalties >= 1);
            }
        }
        assert!(misses > 0, "seeded probe must exercise spot-kick misses");
    }

    #[test]
    fn shot_execution_audit_reconciles_every_kind_without_shootout_goals() {
        let a = team(0, 90);
        let b = team(20, 65);
        let mut kinds = [ShotExecutionAudit::default(); 4];
        for seed in 0..160 {
            let outcome = simulate_knockout(
                &side(&a),
                &side(&b),
                Venue::Neutral,
                (0, 0),
                1.0,
                &mut Pcg64Mcg::new(seed),
            );
            for line in &outcome.stats {
                assert_eq!(
                    line.shot_execution.iter().map(|e| e.attempts).sum::<u32>(),
                    line.shots as u32
                );
                assert_eq!(
                    line.shot_execution.iter().map(|e| e.goals).sum::<u32>(),
                    line.goals as u32
                );
                assert!(
                    (line.shot_execution.iter().map(|e| e.xg).sum::<f64>() - line.xg as f64).abs()
                        < 0.0001
                );
                for (total, shot) in kinds.iter_mut().zip(&line.shot_execution) {
                    assert!(
                        shot.conditional_goals >= 0.0
                            && shot.conditional_goals <= shot.attempts as f64
                    );
                    assert!(
                        shot.conditional_variance >= 0.0
                            && shot.conditional_variance <= shot.attempts as f64 * 0.25
                    );
                    total.add(shot);
                }
            }
        }
        assert!(
            kinds.iter().all(|k| k.attempts > 0),
            "all four actual shot paths must be covered: {kinds:?}"
        );
    }

    #[test]
    fn knockout_extra_time_preserves_regulation_and_reconciles_the_ledger() {
        let a = team(0, 74);
        let b = team(20, 74);
        let mut extra_time_games = 0;
        let mut shootouts = 0;
        for seed in 0..160 {
            let regular = simulate(
                &side(&a),
                &side(&b),
                Venue::Neutral,
                (0, 0),
                &mut Pcg64Mcg::new(seed),
            );
            let settled = simulate_knockout(
                &side(&a),
                &side(&b),
                Venue::Neutral,
                (0, 0),
                1.0,
                &mut Pcg64Mcg::new(seed),
            );
            if regular.goals_a != regular.goals_b {
                assert!(settled.regulation_score.is_none());
                assert!(settled.shootout.is_none());
                assert_eq!(
                    (regular.goals_a, regular.goals_b),
                    (settled.goals_a, settled.goals_b)
                );
                assert_eq!(regular.duration, settled.duration);
            } else {
                extra_time_games += 1;
                assert_eq!(
                    settled.regulation_score,
                    Some((regular.goals_a, regular.goals_b))
                );
                assert_eq!(settled.extra_time_event_start, Some(regular.events.len()));
                assert_eq!(settled.duration, regular.duration + 30);
                assert_eq!(
                    settled.shootout.is_some(),
                    settled.goals_a == settled.goals_b
                );
            }
            for side_a in [true, false] {
                let stats: Vec<_> = settled
                    .stats
                    .iter()
                    .filter(|s| s.side_a == side_a)
                    .collect();
                assert!(stats.iter().all(|s| s.minutes
                    <= if settled.regulation_score.is_some() {
                        120
                    } else {
                        90
                    }));
                let goals: usize = stats.iter().map(|s| s.goals as usize).sum();
                let events = settled
                    .events
                    .iter()
                    .filter(|e| {
                        e.side_a == side_a
                            && matches!(
                                e.kind,
                                EventKind::Goal | EventKind::SetPiece | EventKind::Penalty
                            )
                    })
                    .count();
                assert_eq!(goals, events);
                assert_eq!(
                    goals,
                    if side_a {
                        settled.goals_a
                    } else {
                        settled.goals_b
                    } as usize
                );
                assert_eq!(
                    stats.iter().map(|s| s.shots as u16).sum::<u16>(),
                    if side_a {
                        settled.shots_a
                    } else {
                        settled.shots_b
                    } as u16
                );
            }
            if let Some(s) = &settled.shootout {
                shootouts += 1;
                assert_ne!(s.score_a, s.score_b);
                assert_eq!(
                    s.score_a as usize,
                    s.kicks.iter().filter(|k| k.side_a && k.scored).count()
                );
                assert_eq!(
                    s.score_b as usize,
                    s.kicks.iter().filter(|k| !k.side_a && k.scored).count()
                );
                assert!(s.kicks.windows(2).all(|w| w[0].side_a != w[1].side_a));
                for kick in &s.kicks {
                    let line = settled.stats.iter().find(|p| p.id == kick.taker).unwrap();
                    assert_eq!(line.side_a, kick.side_a);
                    assert!(!line.sent_off);
                    assert!(!settled
                        .events
                        .iter()
                        .any(|e| e.actor == kick.taker && e.kind == EventKind::SubOff));
                }
            }
        }
        assert!(
            extra_time_games > 10 && shootouts > 5,
            "probe must exercise both continuations"
        );
    }

    #[test]
    fn shootouts_reduce_to_equate_and_never_reuse_a_taker_early() {
        let a = team(0, 74);
        let b = team(20, 74);
        let mut ra = Rt::new(&side(&a), true);
        let rb = Rt::new(&side(&b), false);
        ra.out[3] = true;
        for seed in 0..120 {
            let s = take_shootout(&ra, &rb, &mut Pcg64Mcg::new(seed));
            assert!(!s.kicks.iter().any(|k| k.taker == a[3].id));
            for side_a in [true, false] {
                let kicks: Vec<_> = s.kicks.iter().filter(|k| k.side_a == side_a).collect();
                let first: std::collections::HashSet<_> =
                    kicks.iter().take(10).map(|k| k.taker).collect();
                assert_eq!(first.len(), kicks.len().min(10));
                for k in kicks {
                    assert_eq!(k.keeper, if side_a { b[0].id } else { a[0].id });
                }
            }
        }
    }

    #[test]
    fn second_leg_settles_aggregate_not_the_single_match_score() {
        let a = team(0, 74);
        let b = team(20, 74);
        let mut continuations = 0;
        for seed in 0..100 {
            let o = simulate_knockout(
                &side(&a),
                &side(&b),
                Venue::HomeA,
                (0, 2),
                1.0,
                &mut Pcg64Mcg::new(seed),
            );
            if let Some((h, g)) = o.regulation_score {
                continuations += 1;
                assert_eq!(h as u16, g as u16 + 2);
            }
            assert_eq!(
                o.shootout.is_some(),
                o.goals_a as u16 == o.goals_b as u16 + 2
            );
        }
        assert!(continuations > 0);
    }

    #[test]
    fn shot_allocation_does_not_compound_finishing_ability() {
        // Same position, role, fatigue and defensive attention: selection may
        // use finishing once, not a power plus another threshold-based bonus.
        // Execution and the quality of the eventual chance are scored later.
        let mut players = team(0, 75);
        players[8] = mp(8, Position::FWD, Role::Poacher, 80);
        players[9] = mp(9, Position::FWD, Role::Poacher, 95);
        let rt = Rt::new(&side(&players), true);
        let weights = rt.shoot_candidates(None);
        let weight = |id| weights.iter().find(|(i, _)| *i == id).unwrap().1;
        let ability_ratio = rt.eff(9, &rt.finish) / rt.eff(8, &rt.finish);
        assert!(
            (weight(9) / weight(8) - ability_ratio).abs() < 0.0001,
            "equivalent roles compound an ability ratio {ability_ratio} into {}",
            weight(9) / weight(8)
        );
    }

    #[test]
    fn shot_allocation_has_no_goal_triggered_boost_or_record_ceiling() {
        // Hold the actual shot workload and tactical/physical state fixed.
        // Changing whether earlier shots happened to go in must neither feed
        // a hot hand nor turn off the supply at an arbitrary goal count.
        let players = team(0, 85);
        let mut rt = Rt::new(&side(&players), true);
        rt.st[8].shots = 6;
        let before = rt.shoot_candidates(None);
        for goals in 1..=6 {
            rt.st[8].goals = goals;
            assert_eq!(
                before,
                rt.shoot_candidates(None),
                "goal count {goals} changes allocation without a tactical change"
            );
        }
    }

    #[test]
    fn competition_opportunities_change_volume_not_ledger_accounting() {
        let a = team(0, 76);
        let b = team(20, 72);
        let mut totals = Vec::new();
        for rate in [0.8, 1.0, 1.2] {
            let (mut shots, mut xg) = (0u32, 0.0f32);
            for seed in 0..240 {
                let o = simulate_in_environment(
                    &side(&a),
                    &side(&b),
                    Venue::HomeA,
                    (0, 0),
                    rate,
                    &mut Pcg64Mcg::new(seed),
                );
                assert_eq!(
                    o.stats.iter().map(|s| s.goals as u16).sum::<u16>(),
                    o.goals_a as u16 + o.goals_b as u16
                );
                assert!(
                    (o.stats.iter().map(|s| s.xg).sum::<f32>() - o.xg_a - o.xg_b).abs() < 0.001
                );
                shots += o.shots_a as u32 + o.shots_b as u32;
                xg += o.xg_a + o.xg_b;
            }
            totals.push((shots, xg));
        }
        assert!(totals
            .windows(2)
            .all(|p| p[0].0 < p[1].0 && p[0].1 < p[1].1));
        let legacy = simulate(
            &side(&a),
            &side(&b),
            Venue::Neutral,
            (0, 0),
            &mut Pcg64Mcg::new(17),
        );
        let explicit = simulate_in_environment(
            &side(&a),
            &side(&b),
            Venue::Neutral,
            (0, 0),
            1.0,
            &mut Pcg64Mcg::new(17),
        );
        assert_eq!(format!("{legacy:?}"), format!("{explicit:?}"));
    }

    #[test]
    fn maxed_attacker_opponent_ladder() {
        // Fixed low-level supporting cast. Change only the opposing skills,
        // never a name or a league label, and bank independent seeded seasons.
        // This exposes a star who gets many shots but cannot create better
        // openings against much weaker opponents.
        let mut previous_xg_per_90 = f32::INFINITY;
        for opposition in [52, 65, 78, 88] {
            let mut home = team(0, 52);
            home[8].attrs = base_attrs(99);
            home[8].attrs.tackling = 35;
            home[8].attrs.goalkeeping = 8;
            home[8].role = crate::engine::best_role_for(&home[8].attrs, Position::FWD, 3).0;
            home[8].traits = vec![Trait::FinesseShot, Trait::IncisivePass, Trait::Rapid];
            home[8].weak_foot = 4;
            let away = team(100, opposition);
            let (mut goals, mut shots, mut minutes, mut team_goals) = (0u32, 0u32, 0u32, 0u32);
            let mut xg = 0.0f32;
            for seed in [7, 17, 42, 91, 509, 2026] {
                let mut rng = Pcg64Mcg::new(seed);
                for _ in 0..22 {
                    let mut h = side(&home);
                    let mut a = side(&away);
                    let (th, ta) = threat_ratio(&h, &a);
                    h.threat = th;
                    a.threat = ta;
                    let o = simulate(&h, &a, Venue::Neutral, (0, 0), &mut rng);
                    team_goals += o.goals_a as u32;
                    for s in o.stats.iter().filter(|s| s.side_a && s.id == 8) {
                        goals += s.goals as u32;
                        shots += s.shots as u32;
                        xg += s.xg;
                        minutes += s.minutes as u32;
                    }
                    assert_eq!(
                        o.stats
                            .iter()
                            .filter(|s| s.side_a)
                            .map(|s| s.goals as u32)
                            .sum::<u32>(),
                        o.goals_a as u32
                    );
                }
            }
            println!("MISMATCH_LADDER opponent={opposition} role={:?}: goals={goals} xg={xg:.3} shots={shots} minutes={minutes} goals90={:.3} xg_per_shot={:.3} team_goals={team_goals}", home[8].role, goals as f32 * 90.0 / minutes as f32, xg / shots as f32);
            assert!(goals > 0 && shots > goals && minutes > 0);
            // Stronger defending can remove speculative attempts as well as
            // good chances. Conditioning on the few shots that survive can
            // therefore raise xG/shot even as total threat falls. Compare the
            // unconditional chance supply over the same playing-time exposure.
            let xg_per_90 = xg * 90.0 / minutes as f32;
            assert!(
                xg_per_90 < previous_xg_per_90,
                "stronger opposition must reduce expected threat per 90 over independent seasons"
            );
            previous_xg_per_90 = xg_per_90;
        }
    }

    #[test]
    fn saved_benchmark_shot_outcomes_and_deliveries_stay_in_broad_bands() {
        // Saved Big Five 2025-26 team means imply 8.1-9.7 on-target efforts
        // and 8.8-10.0 corners per match. Uniform synthetic squads need a wider
        // band, but must not return to 13+ on-target efforts or corner spam.
        let mut totals = [0.0f32; 5];
        let mut games = 0;
        for seed in [17, 42, 91] {
            let mut rng = Pcg64Mcg::new(seed);
            for quality in [65, 75, 85] {
                let a = team(0, quality);
                let b = team(100, quality);
                for _ in 0..80 {
                    let o = simulate(&side(&a), &side(&b), Venue::HomeA, (0, 0), &mut rng);
                    totals[0] += (o.goals_a + o.goals_b) as f32;
                    totals[1] += o.xg_a + o.xg_b;
                    totals[2] += (o.shots_a + o.shots_b) as f32;
                    totals[3] += o
                        .stats
                        .iter()
                        .map(|s| s.shots_on_target as f32)
                        .sum::<f32>();
                    totals[4] += (o.corners_a + o.corners_b) as f32;
                    games += 1;
                }
            }
        }
        let mean = totals.map(|x| x / games as f32);
        println!("Benchmark shot outcomes: goals/xG/shots/SoT/corners {mean:?} ({games} matches)");
        assert!((2.0..3.4).contains(&mean[0]), "goals {mean:?}");
        assert!((22.0..32.0).contains(&mean[2]), "shots {mean:?}");
        assert!((7.0..11.5).contains(&mean[3]), "on target {mean:?}");
        assert!((8.0..12.0).contains(&mean[4]), "corners {mean:?}");
        assert!((mean[0] - mean[1]).abs() < 0.5, "conversion {mean:?}");
    }

    #[test]
    fn foul_bookings_belong_to_the_offender_across_seeds_and_ability_levels() {
        for seed in [7, 19, 91] {
            for (home, away) in [(65, 65), (78, 78), (90, 70)] {
                let mut rng = Pcg64Mcg::new(seed);
                let a = team(0, home);
                let b = team(20, away);
                let (mut fouls, mut yellows, mut reds) = (0u32, 0u32, 0u32);
                for _ in 0..100 {
                    let o = simulate(&side(&a), &side(&b), Venue::HomeA, (0, 0), &mut rng);
                    for s in &o.stats {
                        assert!(
                            s.yellows <= s.fouls,
                            "seed {seed}, player {}: {} foul bookings from {} fouls",
                            s.id,
                            s.yellows,
                            s.fouls
                        );
                        assert!(
                            !s.sent_off || s.fouls > 0,
                            "this engine only dismisses for recorded challenges"
                        );
                        fouls += s.fouls as u32;
                        yellows += s.yellows as u32;
                        reds += u32::from(s.sent_off);
                    }
                }
                let fpm = fouls as f32 / 100.0;
                let ypm = yellows as f32 / 100.0;
                println!("DISCIPLINE seed={seed} ability={home}/{away}: fouls={fpm:.2}, yellows={ypm:.2}, reds={:.2}", reds as f32 / 100.0);
                assert!((18.0..32.0).contains(&fpm), "fouls per match {fpm:.2}");
                assert!(
                    fouls > yellows * 4,
                    "ordinary fouls should substantially outnumber bookings"
                );
            }
        }
    }

    #[test]
    fn even_match_scores_and_shots_are_realistic() {
        let mut rng = Pcg64Mcg::new(42);
        let (mut gsum, mut ssum, mut n) = (0u32, 0u32, 0u32);
        for _ in 0..300 {
            let a = team(0, 60);
            let b = team(100, 60);
            let o = simulate(&side(&a), &side(&b), Venue::HomeA, (0, 0), &mut rng);
            gsum += (o.goals_a + o.goals_b) as u32;
            ssum += (o.shots_a + o.shots_b) as u32;
            n += 1;
            assert_eq!(o.stats.len(), 22);
            assert!(o.poss_a <= 100);
        }
        let gpg = gsum as f32 / n as f32;
        let spg = ssum as f32 / n as f32 / 2.0;
        assert!(
            (1.8..3.8).contains(&gpg),
            "goals/game {:.2} unrealistic",
            gpg
        );
        assert!(
            (7.0..20.0).contains(&spg),
            "shots/team {:.2} unrealistic",
            spg
        );
    }

    #[test]
    fn stronger_side_wins_more_often() {
        let mut rng = Pcg64Mcg::new(7);
        let (mut strong_wins, mut weak_wins) = (0u32, 0u32);
        for _ in 0..300 {
            let a = team(0, 78);
            let b = team(100, 55);
            let o = simulate(&side(&a), &side(&b), Venue::Neutral, (0, 0), &mut rng);
            if o.goals_a > o.goals_b {
                strong_wins += 1;
            } else if o.goals_b > o.goals_a {
                weak_wins += 1;
            }
        }
        assert!(
            strong_wins > weak_wins * 2,
            "strong {} weak {}",
            strong_wins,
            weak_wins
        );
    }

    #[test]
    fn better_finisher_outscores_a_poor_one() {
        let mut rng = Pcg64Mcg::new(99);
        let mut a = team(0, 62);
        // Turn striker id=8 into an elite finisher, id=9 into a poor one.
        a[8].attrs.shooting = 95;
        a[8].attrs.composure = 90;
        a[9].attrs.shooting = 30;
        a[9].attrs.composure = 40;
        let b = team(100, 62);
        let (mut g_elite, mut g_poor) = (0u32, 0u32);
        for _ in 0..250 {
            let o = simulate(&side(&a), &side(&b), Venue::Neutral, (0, 0), &mut rng);
            for s in &o.stats {
                if s.id == 8 {
                    g_elite += s.goals as u32;
                }
                if s.id == 9 {
                    g_poor += s.goals as u32;
                }
            }
        }
        assert!(g_elite > g_poor * 2, "elite {} poor {}", g_elite, g_poor);
    }

    #[test]
    fn rare_elite_attributes_have_measurable_match_influence() {
        // Paired generic profiles: no player names, guaranteed scorelines or
        // league-specific multipliers. Isolate quality with equal teammates,
        // opponent, role, minutes opportunity and independent season seeds.
        let opponent = team(100, 75);
        let mut samples = Vec::new();
        for level in [84, 94] {
            let mut xi = team(0, 75);
            let a = &mut xi[8].attrs;
            a.shooting = level;
            a.composure = level;
            a.dribbling = level;
            a.pace = level;
            a.vision = level;
            a.passing = level;
            a.first_touch = level;
            let (mut goals, mut shots, mut minutes, mut xg) = (0u32, 0u32, 0u32, 0.0);
            for seed in [17u128, 42, 91, 123, 509, 2026, 2030, 4242] {
                let mut rng = Pcg64Mcg::new(seed);
                for _ in 0..38 {
                    let outcome = simulate(
                        &side(&xi),
                        &side(&opponent),
                        Venue::Neutral,
                        (0, 0),
                        &mut rng,
                    );
                    let line = outcome.stats.iter().find(|s| s.id == 8).unwrap();
                    goals += line.goals as u32;
                    shots += line.shots as u32;
                    minutes += line.minutes as u32;
                    xg += line.xg;
                }
            }
            println!("QUALITY {level}: {goals} G, {shots} shots, {xg:.2} xG, {minutes} minutes over 8 seasons");
            samples.push((goals, shots, xg));
        }
        assert!(
            samples[1].0 > samples[0].0,
            "elite goal influence vanished: {samples:?}"
        );
        assert!(
            samples[1].2 > samples[0].2,
            "elite chance access vanished: {samples:?}"
        );
    }

    #[test]
    #[ignore = "diagnostic multi-season creation-concentration sample"]
    fn creation_concentration_probe() {
        for (label, quality, opponent_quality) in [
            ("balanced", 75, 75),
            ("sole-creator", 75, 75),
            ("dominant-sole-creator", 80, 65),
        ] {
            let mut xi = team(0, quality);
            xi[5].role = Role::AdvancedPlaymaker;
            xi[6].role = Role::Anchor;
            xi[7].role = Role::BoxToBox;
            if label != "balanced" {
                xi[5].attrs.passing = 94;
                xi[5].attrs.vision = 94;
            }
            let opponent = team(100, opponent_quality);
            let weights = Rt::new(&side(&xi), true).creator_candidates();
            let expected_share = weights.iter().find(|(id, _)| *id == 5).unwrap().1
                / weights.iter().map(|(_, weight)| weight).sum::<f32>();
            let mut rows = Vec::new();
            for seed in [17u128, 42, 91, 123, 509, 2026, 2030, 4242] {
                let mut rng = Pcg64Mcg::new(seed);
                let (mut goals, mut assists, mut key_passes, mut minutes) =
                    (0u32, 0u32, 0u32, 0u32);
                for _ in 0..38 {
                    let o = simulate(
                        &side(&xi),
                        &side(&opponent),
                        Venue::Neutral,
                        (0, 0),
                        &mut rng,
                    );
                    let creator = o.stats.iter().find(|p| p.id == 5).unwrap();
                    goals += o.goals_a as u32;
                    assists += creator.assists as u32;
                    key_passes += creator.key_passes as u32;
                    minutes += creator.minutes as u32;
                }
                assert!(assists <= key_passes && assists <= goals);
                rows.push((seed, goals, assists, key_passes, minutes));
            }
            println!("CREATION {label}: nominal_share={expected_share:.3}; (seed, team_goals, assists, key_passes, minutes)={rows:?}");
        }
    }

    #[test]
    fn a_creator_produces_more_assists_than_a_poacher() {
        let mut rng = Pcg64Mcg::new(123);
        let mut a = team(0, 64);
        // Midfielder id=5 is a pure creator; forward id=8 is a pure poacher.
        a[5].attrs.vision = 96;
        a[5].attrs.passing = 96;
        a[8].attrs.vision = 30;
        a[8].attrs.passing = 30;
        a[8].attrs.shooting = 90;
        let b = team(100, 64);
        let (mut creator_a, mut poacher_a) = (0u32, 0u32);
        for _ in 0..250 {
            let o = simulate(&side(&a), &side(&b), Venue::Neutral, (0, 0), &mut rng);
            for s in &o.stats {
                if s.id == 5 {
                    creator_a += s.assists as u32;
                }
                if s.id == 8 {
                    poacher_a += s.assists as u32;
                }
            }
        }
        assert!(
            creator_a > poacher_a,
            "creator {} poacher {}",
            creator_a,
            poacher_a
        );
    }

    #[test]
    fn top_scorer_assist_ratio_is_sane() {
        // The 59g/3a artefact check: over a season-length sample, a team's main
        // striker should also chip in a believable number of assists, because
        // assists come from real key passes, not a decoupled lottery.
        let mut rng = Pcg64Mcg::new(2024);
        let a = team(0, 70);
        let b = team(100, 60);
        let (mut goals, mut assists) = (0u32, 0u32);
        for _ in 0..38 {
            let o = simulate(&side(&a), &side(&b), Venue::HomeA, (0, 0), &mut rng);
            for s in &o.stats {
                if s.side_a {
                    goals += s.goals as u32;
                    assists += s.assists as u32;
                }
            }
        }
        // Team-wide, assists should be a large fraction of goals (most goals are
        // assisted), never the ~5% the old engine produced for a lone poacher.
        assert!(
            assists * 3 > goals,
            "assists {} vs goals {} — ratio too low",
            assists,
            goals
        );
    }

    #[test]
    fn losing_manager_pushes_up_opponent_drops_off() {
        // Same scoreline, read from both dugouts late in the game.
        let chasing = decide_mentality(1.2, -2, 80, 1.0, 1.0);
        let leading = decide_mentality(1.2, 2, 80, 1.0, 1.0);
        assert!(
            chasing > 1,
            "a manager 2 down at 80' should attack, got {}",
            chasing
        );
        assert!(
            leading < 0,
            "a manager 2 up at 80' should defend, got {}",
            leading
        );
        // Ambition matters: a gung-ho boss chases harder than a pragmatic one.
        let gung_ho = decide_mentality(1.5, -1, 85, 1.0, 1.0);
        let pragmatic = decide_mentality(0.7, -1, 85, 1.0, 1.0);
        assert!(gung_ho >= pragmatic);
    }

    #[test]
    fn underdogs_park_the_bus_favourites_attack() {
        // Same even scoreline at kickoff: only the matchup read differs.
        let dog = decide_mentality(1.0, 0, 1, 1.0, 0.5);
        let even = decide_mentality(1.0, 0, 1, 1.0, 1.0);
        let fav = decide_mentality(1.0, 0, 1, 1.0, 2.0);
        assert!(
            dog < even,
            "half-strength side should start cagier: {}",
            dog
        );
        assert!(
            fav > even,
            "double-strength side should start hotter: {}",
            fav
        );
        // ...but a two-goal deficit still drags even an underdog forward.
        let dog_chasing = decide_mentality(1.0, -2, 80, 1.0, 0.5);
        assert!(dog_chasing > dog);
    }

    #[test]
    fn threat_ratio_favors_the_better_xi() {
        let strong = team(0, 78);
        let weak = team(100, 55);
        let (ts, tw) = threat_ratio(&side(&strong), &side(&weak));
        assert!(ts > 1.2, "strong side threat {} should exceed 1.2", ts);
        assert!(tw < 1.0, "weak side threat {} should sit below 1.0", tw);
        let (e1, e2) = threat_ratio(&side(&strong), &side(&strong));
        assert!((e1 - 1.0).abs() < 0.05 && (e2 - 1.0).abs() < 0.05);
    }

    #[test]
    fn marking_identifies_danger_and_stopper() {
        // A 99-finisher among 70s must be the danger man; a 95-defender among
        // 70s must be the stopper. Everything downstream keys off these two.
        let mut attackers = team(0, 70);
        attackers[8].attrs.shooting = 99;
        attackers[8].attrs.composure = 95;
        attackers[8].attrs.pace = 99;
        let mut defenders = team(100, 70);
        defenders[2].attrs.tackling = 95;
        defenders[2].attrs.strength = 92;
        let ra = Rt::new(&side(&attackers), true);
        let rb = Rt::new(&side(&defenders), false);
        assert_eq!(
            ra.danger_man(),
            Some(8),
            "danger man must be the 99-finisher"
        );
        assert_eq!(rb.stopper(), Some(2), "stopper must be the 95-defender");
    }

    #[test]
    fn elite_stopper_strangles_star() {
        // Same 99-finishing star, same teammates, same seed: the only
        // difference is the opposing stopper (95 vs 60 defending). If
        // man-marking is real, the star scores clearly fewer against the
        // elite stopper — emerging purely from the duel, no caps anywhere.
        fn star_side() -> Vec<MatchPlayer> {
            let mut t = team(0, 76);
            t[8].attrs.shooting = 99;
            t[8].attrs.composure = 95;
            t[8].attrs.pace = 99;
            t[8].attrs.dribbling = 90;
            t
        }
        fn opp_with_stopper(tackling: u8, strength: u8) -> Vec<MatchPlayer> {
            let mut t = team(100, 72);
            t[2].attrs.tackling = tackling;
            t[2].attrs.strength = strength;
            t
        }
        let count_star = |opp: &[MatchPlayer], seed: u64| {
            let atk = star_side();
            let mut rng = Pcg64Mcg::new(seed as u128);
            let mut g = 0u32;
            for _ in 0..100 {
                let o = simulate(&side(&atk), &side(opp), Venue::Neutral, (0, 0), &mut rng);
                for s in &o.stats {
                    if s.side_a && s.id == 8 {
                        g += s.goals as u32;
                    }
                }
            }
            g
        };
        let weak_opp = opp_with_stopper(60, 60);
        let elite_opp = opp_with_stopper(95, 92);
        let g_weak = count_star(&weak_opp, 500);
        let g_elite = count_star(&elite_opp, 500);
        assert!(
            g_elite * 10 < g_weak * 9,
            "elite stopper {} should hold the star below weak stopper {}",
            g_elite,
            g_weak
        );
    }

    #[test]
    fn injury_chance_is_attribute_driven() {
        // Fatigue raises it, robustness lowers it, and it never becomes a
        // coin-flip on a single foul.
        let fresh = injury_chance(70.0, 55.0, 0.0);
        let spent = injury_chance(70.0, 55.0, 0.9);
        assert!(
            spent > fresh,
            "fatigue should raise injury risk: {} vs {}",
            spent,
            fresh
        );
        let fragile = injury_chance(80.0, 30.0, 0.3);
        let sturdy = injury_chance(80.0, 80.0, 0.3);
        assert!(
            fragile > sturdy,
            "robustness should lower risk: {} vs {}",
            fragile,
            sturdy
        );
        for f in [0.0f32, 0.5, 1.0] {
            let p = injury_chance(99.0, 1.0, f);
            assert!((0.0..=0.4).contains(&p), "prob {} out of range", p);
        }
    }

    #[test]
    fn injuries_occur_but_are_not_epidemic() {
        // Over a season, injuries happen yet stay believable (nowhere near one
        // every game, and not zero either).
        let mut rng = Pcg64Mcg::new(88);
        let a = team(0, 62);
        let b = team(100, 62);
        let mut injuries = 0u32;
        let matches = 200;
        for _ in 0..matches {
            let o = simulate(&side(&a), &side(&b), Venue::Neutral, (0, 0), &mut rng);
            injuries += o.stats.iter().filter(|s| s.injury_days > 0).count() as u32;
        }
        let per_match = injuries as f32 / matches as f32;
        assert!(injuries > 0, "no injuries in {} matches", matches);
        assert!(
            per_match < 1.5,
            "injury rate {:.2}/match too high",
            per_match
        );
    }

    #[test]
    fn pass_completion_lands_in_a_real_band() {
        let mut rng = Pcg64Mcg::new(321);
        let mut good = team(0, 62);
        for p in good.iter_mut() {
            p.attrs.passing = 88;
            p.attrs.vision = 85;
            p.attrs.first_touch = 85;
        }
        let b = team(100, 62);
        let (mut att, mut cmp) = (0u32, 0u32);
        for _ in 0..38 {
            let o = simulate(&side(&good), &side(&b), Venue::Neutral, (0, 0), &mut rng);
            for s in &o.stats {
                if s.side_a {
                    att += s.passes_att as u32;
                    cmp += s.passes_cmp as u32;
                }
            }
        }
        let pct = cmp as f32 / att.max(1) as f32;
        assert!(
            (0.72..0.92).contains(&pct),
            "team pass completion {:.3} out of real band",
            pct
        );
        assert!(
            att as f32 / 38.0 > 250.0,
            "too few passes/game: {:.0}",
            att as f32 / 38.0
        );
    }

    #[test]
    fn set_pieces_happen_at_real_rates() {
        // Corners, free-kick fouls and dead-ball goals must all occur, at
        // believable volumes: ~3-8 corners per team per match, and a visible
        // but minority share of goals from set pieces (~15-30% in reality).
        let mut rng = Pcg64Mcg::new(777);
        let a = team(0, 64);
        let b = team(100, 64);
        let (mut corners, mut sp, mut goals, mut matches) = (0u32, 0u32, 0u32, 0u32);
        for _ in 0..120 {
            let o = simulate(&side(&a), &side(&b), Venue::Neutral, (0, 0), &mut rng);
            corners += (o.corners_a + o.corners_b) as u32;
            sp += (o.sp_goals_a + o.sp_goals_b) as u32;
            goals += (o.goals_a + o.goals_b) as u32;
            matches += 1;
        }
        let cpg = corners as f32 / matches as f32 / 2.0;
        assert!(cpg > 1.5, "almost no corners ({:.2}/team/match)", cpg);
        assert!(cpg < 12.0, "corner spam ({:.2}/team/match)", cpg);
        assert!(sp > 0, "no set-piece goals in {} matches", matches);
        let share = sp as f32 / goals.max(1) as f32;
        assert!(
            share < 0.55,
            "set pieces decide too much ({:.0}% of goals)",
            share * 100.0
        );
    }

    #[test]
    fn aerial_monsters_win_dead_balls() {
        // A side of giants should outscore an otherwise identical side of
        // midgets from set pieces over a sample — heading must matter.
        let mut rng = Pcg64Mcg::new(31337);
        let mut giants = team(0, 62);
        for p in giants.iter_mut() {
            if p.pos != Position::GK {
                p.attrs.heading = 95;
                p.attrs.strength = 92;
            }
        }
        let mut midgets = team(100, 62);
        for p in midgets.iter_mut() {
            if p.pos != Position::GK {
                p.attrs.heading = 30;
                p.attrs.strength = 35;
            }
        }
        let (mut g_sp, mut m_sp) = (0u32, 0u32);
        for _ in 0..150 {
            let o = simulate(
                &side(&giants),
                &side(&midgets),
                Venue::Neutral,
                (0, 0),
                &mut rng,
            );
            g_sp += o.sp_goals_a as u32;
            m_sp += o.sp_goals_b as u32;
        }
        assert!(
            g_sp > m_sp,
            "aerial giants {} should beat midgets {} from dead balls",
            g_sp,
            m_sp
        );
    }

    /// A maxed wonderkid (99 finishing/pace/composure) among good — not great —
    /// teammates, facing good defenses, over a full 38-game season. Guards the
    /// late-era pathology where one such player hits 60-80 league goals: even
    /// a generational talent must land under ~55 (Messi's 50 is the precedent).
    #[test]
    fn wonderkid_season_stays_inside_precedent() {
        fn star(id: usize, pos: Position, role: Role, heat: u8, craft: u8) -> MatchPlayer {
            let mut a = base_attrs(78);
            if pos == Position::FWD {
                a.shooting = heat;
                a.composure = 95;
                a.pace = heat;
                a.dribbling = 90;
                a.passing = craft;
                a.vision = craft;
            } else {
                a.passing = craft;
                a.vision = craft;
            }
            MatchPlayer {
                id,
                pos,
                role,
                attrs: a,
                start_fatigue: 0.0,
                form: 1.0,
                traits: Vec::new(),
                weak_foot: 3,
                foot: Foot::Right,
            }
        }
        let mut home = vec![star(0, Position::GK, Role::Goalkeeper, 78, 78)];
        for k in 0..4 {
            home.push(star(1 + k, Position::DEF, Role::CentralDefender, 78, 78));
        }
        home.push(star(5, Position::MID, Role::Anchor, 78, 78));
        home.push(star(6, Position::MID, Role::BoxToBox, 78, 82));
        home.push(star(7, Position::MID, Role::AdvancedPlaymaker, 78, 88));
        // The wonderkid: 99 finishing/pace, elite dribbling, decent craft.
        home.push(star(8, Position::FWD, Role::Poacher, 99, 72));
        home.push(star(9, Position::FWD, Role::InsideForward, 84, 80));
        home.push(star(10, Position::FWD, Role::Winger, 80, 82));
        let away = team(100, 78);
        let mut rng = Pcg64Mcg::new(4242);
        let mut goals = 0u32;
        let mut shots = 0u32;
        for _ in 0..38 {
            let o = simulate(&side(&home), &side(&away), Venue::HomeA, (0, 0), &mut rng);
            for s in &o.stats {
                if s.side_a && s.id == 8 {
                    goals += s.goals as u32;
                    shots += s.shots as u32;
                }
            }
        }
        assert!(
            goals < 56,
            "wonderkid hit {} goals on {} shots in 38 games — 60-80-goal pathology",
            goals,
            shots
        );
    }

    /// Regression guard for the late-era 60-80-goal pathology: a 99-finishing
    /// wonderkid farming a weak league (dominant side) or carrying weak
    /// teammates (sole star) must stay inside precedent. If this fails, shot
    /// volume or conversion in mismatches has blown out again.
    ///
    /// Diagnostic scaffold: set PROBE_PRINT to true to print per-config
    /// tallies while hunting the next spike mechanism.
    #[test]
    fn wonderkid_environments_probe() {
        fn mk(id: usize, pos: Position, role: Role, v: u8) -> MatchPlayer {
            MatchPlayer {
                id,
                pos,
                role,
                attrs: base_attrs(v),
                start_fatigue: 0.0,
                form: 1.0,
                traits: Vec::new(),
                weak_foot: 3,
                foot: Foot::Right,
            }
        }
        fn star9() -> MatchPlayer {
            let mut a = base_attrs(78);
            a.shooting = 99;
            a.composure = 95;
            a.pace = 99;
            a.dribbling = 90;
            a.passing = 72;
            a.vision = 72;
            MatchPlayer {
                id: 8,
                pos: Position::FWD,
                role: Role::Poacher,
                attrs: a,
                start_fatigue: 0.0,
                form: 1.0,
                traits: Vec::new(),
                weak_foot: 3,
                foot: Foot::Right,
            }
        }
        // Dominant: 88 teammates vs 65 opposition.
        let mut dom = vec![mk(0, Position::GK, Role::Goalkeeper, 86)];
        for k in 0..4 {
            dom.push(mk(1 + k, Position::DEF, Role::CentralDefender, 86));
        }
        dom.push(mk(5, Position::MID, Role::Anchor, 86));
        dom.push(mk(6, Position::MID, Role::BoxToBox, 86));
        dom.push(mk(7, Position::MID, Role::AdvancedPlaymaker, 88));
        dom.push(star9());
        dom.push(mk(9, Position::FWD, Role::InsideForward, 86));
        dom.push(mk(10, Position::FWD, Role::Winger, 86));
        let weak = team(100, 65);
        // Sole star: 70 teammates vs 65 opposition.
        let mut solo = vec![mk(0, Position::GK, Role::Goalkeeper, 70)];
        for k in 0..4 {
            solo.push(mk(1 + k, Position::DEF, Role::CentralDefender, 70));
        }
        solo.push(mk(5, Position::MID, Role::Anchor, 70));
        solo.push(mk(6, Position::MID, Role::BoxToBox, 70));
        solo.push(mk(7, Position::MID, Role::AdvancedPlaymaker, 72));
        solo.push(star9());
        solo.push(mk(9, Position::FWD, Role::InsideForward, 70));
        solo.push(mk(10, Position::FWD, Role::Winger, 70));
        // Maxed-everything spike candidate: 99s across the board (including
        // heading, so he also hogs every dead ball), morale-pinned team vs a
        // demoralized weak league — the late-decade perfect storm.
        fn maxed(id: usize, pos: Position, role: Role, form: f32) -> MatchPlayer {
            MatchPlayer {
                id,
                pos,
                role,
                attrs: base_attrs(99),
                start_fatigue: 0.0,
                form,
                traits: Vec::new(),
                weak_foot: 3,
                foot: Foot::Right,
            }
        }
        let mut storm = vec![maxed(0, Position::GK, Role::Goalkeeper, 1.05)];
        for k in 0..4 {
            storm.push(maxed(1 + k, Position::DEF, Role::CentralDefender, 1.05));
        }
        storm.push(maxed(5, Position::MID, Role::Anchor, 1.05));
        storm.push(maxed(6, Position::MID, Role::BoxToBox, 1.05));
        storm.push(maxed(7, Position::MID, Role::AdvancedPlaymaker, 1.05));
        storm.push(maxed(8, Position::FWD, Role::Poacher, 1.05));
        storm.push(maxed(9, Position::FWD, Role::InsideForward, 1.05));
        storm.push(maxed(10, Position::FWD, Role::Winger, 1.05));
        let mut weak_demoralized = team(200, 62);
        for p in weak_demoralized.iter_mut() {
            p.form = 0.93;
        }
        let mut rng = Pcg64Mcg::new(99);
        for (label, xi, max_goals, max_shots) in [
            // Goal caps include the realistic red-card tax: at the calibrated
            // ~0.1 reds/match (see discipline_rates_look_like_a_real_league),
            // a maxed side faces ten men a couple of times a season and pockets
            // 2-4 extra goals — the cap is 60, not 55, so the guard stays about
            // VOLUME pathology (60+ goal freak seasons) rather than punishing
            // the discipline mechanic for existing.
            ("dominant", &dom, 60u32, 1150u32),
            ("sole-star", &solo, 50u32, 800u32),
        ] {
            let (mut g, mut sh) = (0u32, 0u32);
            let mut sha = 0u32;
            // Test the sustained rate over independent seasons, not whether
            // one 38-match draw happens to land either side of a hard boundary.
            // Keep a separate ceiling on individual outlier seasons.
            const SEASONS: u32 = 8;
            for seed in 0..SEASONS {
                let mut rng = Pcg64Mcg::new(99 + seed as u128);
                let mut season_goals = 0;
                for _ in 0..38 {
                    let o = simulate(&side(xi), &side(&weak), Venue::HomeA, (0, 0), &mut rng);
                    sha += o.shots_a as u32;
                    for s in &o.stats {
                        if s.side_a && s.id == 8 {
                            season_goals += s.goals as u32;
                            sh += s.shots as u32;
                        }
                    }
                }
                assert!(
                    season_goals < 80,
                    "{label}: {season_goals}-goal outlier season"
                );
                g += season_goals;
            }
            println!(
                "PROBE {label}: {:.1} star goals, {:.1} star shots/season over {SEASONS} seeds",
                g as f32 / SEASONS as f32,
                sh as f32 / SEASONS as f32
            );
            assert!(
                g < max_goals * SEASONS,
                "{}: wonderkid hit {} goals on {} shots across 8 seasons — mismatch pathology",
                label,
                g,
                sh
            );
            assert!(
                sha < max_shots * SEASONS,
                "{}: dominant side took {} shots in 38 games — volume pathology",
                label,
                sha
            );
        }
        // The perfect storm must also stay sane: a maxed XI vs demoralized
        // farmers is the absolute ceiling of what the engine can produce, and
        // even that has to read like football, not pinball.
        {
            let (mut g, mut sh, mut cor, mut sp) = (0u32, 0u32, 0u32, 0u32);
            for _ in 0..38 {
                let o = simulate(
                    &side(&storm),
                    &side(&weak_demoralized),
                    Venue::HomeA,
                    (0, 0),
                    &mut rng,
                );
                cor += (o.corners_a + o.corners_b) as u32;
                sp += (o.sp_goals_a + o.sp_goals_b) as u32;
                for s in &o.stats {
                    if s.side_a && s.id == 8 {
                        g += s.goals as u32;
                        sh += s.shots as u32;
                    }
                }
            }
            println!(
                "PROBE storm: star {} on {} (corners {}, sp goals {})",
                g, sh, cor, sp
            );
            assert!(
                g < 80,
                "perfect-storm star hit {} goals on {} shots — ceiling pathology",
                g,
                sh
            );
        }
        // Rotation asymmetry: the talisman plays every game while his fellow
        // attackers sit ~35% of the time, replaced by weaker benchwarmers.
        // This must not manufacture hog-share beyond precedent.
        {
            let (mut g, mut sh) = (0u32, 0u32);
            for _ in 0..38 {
                let mut xi = storm.clone();
                for i in [6usize, 7, 9, 10] {
                    if rng.gen::<f32>() < 0.35 {
                        xi[i].attrs = base_attrs(72);
                    }
                }
                let o = simulate(
                    &side(&xi),
                    &side(&weak_demoralized),
                    Venue::HomeA,
                    (0, 0),
                    &mut rng,
                );
                for s in &o.stats {
                    if s.side_a && s.id == 8 {
                        g += s.goals as u32;
                        sh += s.shots as u32;
                    }
                }
            }
            println!("PROBE rotation-asymmetry: star {} on {}", g, sh);
            assert!(
                g < 78,
                "rotation-asymmetry star hit {} goals on {} shots — share pathology",
                g,
                sh
            );
        }
    }

    #[test]
    fn substitutes_use_their_own_attributes() {
        let xi = team(0, 45);
        let bench: Vec<_> = xi
            .iter()
            .enumerate()
            .map(|(i, p)| mp(50 + i, p.pos, p.role, 95))
            .collect();
        let mut s = side(&xi);
        s.bench = &bench;
        let mut rt = Rt::new(&s, true);
        rt.fat.fill(0.7);
        let mut events = Vec::new();
        maybe_substitute(&mut rt, 65, 0, 0, &mut events, &mut Pcg64Mcg::new(7));
        let i = rt.st.iter().position(|s| !s.started).expect("sub came on");
        let incoming = vec![rt.p[i].clone()];
        let expected = Rt::new(&side(&incoming), true);
        assert_eq!(rt.passing[i], expected.passing[0]);
        assert_eq!(rt.finish[i], expected.finish[0]);
        assert_eq!(rt.defend[i], expected.defend[0]);
        assert_eq!(rt.shoot_tend[i], expected.shoot_tend[0]);
    }

    #[test]
    fn technical_creators_keep_influence_after_losing_pace() {
        let mut slow = team(0, 70);
        slow[8].role = Role::FalseNine;
        slow[8].attrs.vision = 96;
        slow[8].attrs.passing = 94;
        slow[8].attrs.dribbling = 90;
        slow[8].attrs.composure = 95;
        slow[8].attrs.pace = 45;
        slow[8].attrs.stamina = 60;
        let mut fast = slow.clone();
        fast[8].attrs.pace = 90;
        let mut ordinary = slow.clone();
        ordinary[8].attrs.vision = 65;
        ordinary[8].attrs.passing = 65;
        ordinary[8].attrs.dribbling = 65;
        let opponent = team(100, 70);
        let mut totals = Vec::new();
        for squad in [&slow, &fast, &ordinary] {
            let mut kp = 0u32;
            for seed in [17, 42, 91] {
                let mut rng = Pcg64Mcg::new(seed);
                for _ in 0..80 {
                    let o = simulate(
                        &side(squad),
                        &side(&opponent),
                        Venue::Neutral,
                        (0, 0),
                        &mut rng,
                    );
                    kp += o.stats.iter().find(|s| s.id == 8).unwrap().key_passes as u32;
                }
            }
            totals.push(kp);
        }
        assert!(
            totals[0] > totals[2] * 3 / 2,
            "vision must affect creation: {totals:?}"
        );
        assert!(
            totals[0] * 4 > totals[1] * 3,
            "pace loss must not erase vision: {totals:?}"
        );
        println!(
            "Creator KP over 240 matches: slow elite {}, fast elite {}, ordinary {}",
            totals[0], totals[1], totals[2]
        );
    }

    #[test]
    fn scoring_playmakers_keep_both_jobs_and_finishing_is_not_sprint_speed() {
        let mut a = team(0, 70);
        a[5].role = Role::AdvancedPlaymaker;
        a[5].attrs.shooting = 92;
        a[5].attrs.composure = 95;
        a[5].attrs.first_touch = 94;
        let rt = Rt::new(&side(&a), true);
        let mut slow = a.clone();
        slow[5].attrs.pace = 35;
        let aged = Rt::new(&side(&slow), true);
        assert_eq!(rt.finish[5], aged.finish[5]);
        let mut provider = a.clone();
        provider[5].attrs.shooting = 55;
        let pure_provider = Rt::new(&side(&provider), true);
        assert!(rt.shoot_tend[5] > pure_provider.shoot_tend[5] * 1.4);
        assert_eq!(rt.creation[5], pure_provider.creation[5]);
    }

    #[test]
    fn injured_players_can_be_replaced_but_red_cards_cannot() {
        for slot in [0, 6] {
            let xi = team(0, 70);
            let bench = vec![mp(50, xi[slot].pos, xi[slot].role, 75)];
            let mut s = side(&xi);
            s.bench = &bench;
            let mut rt = Rt::new(&s, true);
            rt.out[slot] = true;
            rt.st[slot].injury_days = 14;
            rt.st[slot].minutes = 20;
            rt.subs_pending_cover = true;
            maybe_substitute(&mut rt, 22, 0, 0, &mut Vec::new(), &mut Pcg64Mcg::new(7));
            assert_eq!(rt.p[slot].id, 50, "injured slot {slot} not replaced");
            assert!(!rt.out[slot], "replacement must be able to play");
            assert_eq!(rt.departed[0].minutes, 20);

            let mut rt = Rt::new(&s, true);
            rt.out[slot] = true;
            rt.st[slot].sent_off = true;
            rt.subs_pending_cover = true;
            maybe_substitute(&mut rt, 22, 0, 0, &mut Vec::new(), &mut Pcg64Mcg::new(7));
            assert!(rt.out[slot], "a sent-off player cannot return via a sub");
            assert!(rt.st[slot].sent_off);
        }
    }

    #[test]
    fn set_piece_shots_have_xg_and_no_self_assists() {
        let xi = team(0, 85);
        let opponents = team(100, 70);
        let mut atk = Rt::new(&side(&xi), true);
        let mut def = Rt::new(&side(&opponents), false);
        let mut rng = Pcg64Mcg::new(123);
        let mut shots = 0;
        let mut events = Vec::new();
        for _ in 0..40 {
            take_free_kick(
                &mut atk,
                &mut def,
                30,
                true,
                &mut shots,
                &mut events,
                &mut rng,
            );
        }
        assert!(shots > 0);
        assert!(atk.st.iter().map(|s| s.xg).sum::<f32>() > 0.0);
        assert!(events.iter().all(|e| e.assist != Some(e.actor)));
        // A lone outfielder cannot both take the delivery and head it.
        let lone = vec![mp(500, Position::MID, Role::BoxToBox, 70)];
        let mut atk = Rt::new(&side(&lone), true);
        let mut shots = 0;
        for _ in 0..40 {
            header_attempt(
                &mut atk,
                &mut def,
                0,
                30,
                true,
                &mut shots,
                &mut events,
                &mut rng,
            );
        }
        assert_eq!(shots, 0);
    }

    #[test]
    fn match_ledgers_reconcile_across_quality_levels_and_seeds() {
        for seed in [17, 42, 991] {
            let mut rng = Pcg64Mcg::new(seed);
            for (qa, qb) in [(60, 60), (78, 76), (85, 65)] {
                let a = team(0, qa);
                let b = team(100, qb);
                let ba = team(200, qa - 5);
                let bb = team(300, qb - 5);
                let mut sa = side(&a);
                let mut sb = side(&b);
                sa.bench = &ba;
                sb.bench = &bb;
                for _ in 0..30 {
                    let o = simulate(&sa, &sb, Venue::HomeA, (0, 0), &mut rng);
                    assert!((92..=98).contains(&o.duration));
                    assert!(o.events.iter().all(|e| e.minute <= o.duration));
                    assert!(o.events.windows(2).all(|w| w[0].minute <= w[1].minute));
                    assert!(o.events.iter().all(|e| e.assist != Some(e.actor)));
                    for s in &o.stats {
                        assert!(s.shots_on_target <= s.shots && s.goals <= s.shots_on_target);
                        assert!(s.passes_cmp <= s.passes_att);
                        assert!((1..=90).contains(&s.minutes));
                        assert!(s.shots == 0 || s.xg > 0.0, "shot missing xG");
                        let e = &s.evidence;
                        assert!(e.progression_passes <= e.pressure_passes_cmp);
                        assert!(e.pressure_passes_cmp <= e.pressure_passes_att);
                        assert!(e.pressure_passes_cmp <= s.passes_cmp as u32);
                        assert!(e.progression_carries <= s.dribbles_cmp as u32);
                        assert!(e.dribbled_past + e.take_on_fouls <= e.take_on_challenges);
                        assert!(e.aerial_won <= e.aerial_contests);
                        assert!(e.clearances <= e.aerial_won);
                        assert_eq!(e.shots_faced, s.saves as u32 + e.goals_conceded);
                        assert!(
                            e.model_goal_threat >= 0.0
                                && e.model_goal_threat <= e.shots_faced as f32
                        );
                        assert!(e.xa >= 0.0);
                        assert!(!s.clean_sheet || s.minutes >= 60);
                    }
                    for (is_a, goals, shots, xg) in [
                        (true, o.goals_a, o.shots_a, o.xg_a),
                        (false, o.goals_b, o.shots_b, o.xg_b),
                    ] {
                        let lines: Vec<_> = o.stats.iter().filter(|s| s.side_a == is_a).collect();
                        assert_eq!(lines.iter().filter(|s| s.started).count(), 11);
                        assert_eq!(
                            lines
                                .iter()
                                .map(|s| s.id)
                                .collect::<std::collections::HashSet<_>>()
                                .len(),
                            lines.len()
                        );
                        assert_eq!(
                            lines.iter().map(|s| s.goals as u16).sum::<u16>(),
                            goals as u16
                        );
                        assert_eq!(lines.iter().map(|s| s.shots as u16).sum::<u16>(), shots);
                        assert!((lines.iter().map(|s| s.xg).sum::<f32>() - xg).abs() < 0.0001);
                        assert!(lines.iter().map(|s| s.evidence.xa).sum::<f32>() <= xg + 0.0001);
                        assert_eq!(
                            o.events
                                .iter()
                                .filter(|e| e.side_a == is_a
                                    && matches!(
                                        e.kind,
                                        EventKind::Goal | EventKind::SetPiece | EventKind::Penalty
                                    ))
                                .count(),
                            goals as usize
                        );
                    }
                }
            }
        }
    }

    #[test]
    fn stopped_substitutes_keep_the_minutes_they_played() {
        let xi = team(0, 70);
        let mut rt = Rt::new(&side(&xi), true);
        rt.entry[8] = 60;
        rt.st[8].started = false;
        rt.st[8].sent_off = true;
        rt.st[8].minutes = 15;
        rt.out[8] = true;
        finalize_ratings(&mut rt, 0);
        assert_eq!(rt.st[8].minutes, 15);
        assert_eq!(rt.st[0].minutes, 90);
    }

    #[test]
    fn creative_mismatches_do_not_manufacture_penalties() {
        for (qa, qb) in [(72, 72), (90, 55)] {
            let a = team(0, qa);
            let b = team(100, qb);
            let mut rng = Pcg64Mcg::new(816);
            let mut penalties = 0;
            for _ in 0..300 {
                let o = simulate(&side(&a), &side(&b), Venue::HomeA, (0, 0), &mut rng);
                penalties += o.stats.iter().map(|s| s.penalties as u32).sum::<u32>();
                assert!(o
                    .events
                    .iter()
                    .filter(|e| e.kind == EventKind::Penalty)
                    .all(|e| e.assist.is_none()));
            }
            let per_match = penalties as f32 / 300.0;
            assert!(
                (0.05..0.65).contains(&per_match),
                "{qa} vs {qb}: {per_match:.2} penalties/match"
            );
        }
    }

    #[test]
    fn league_shape_is_stable_across_seeds_and_ability_bands() {
        for quality in [60, 75, 85] {
            let a = team(0, quality);
            let b = team(100, quality);
            let (mut goals, mut shots, mut xg, mut n) = (0u32, 0u32, 0.0f32, 0u32);
            for seed in [17, 42, 991] {
                let mut rng = Pcg64Mcg::new(seed);
                for _ in 0..100 {
                    let o = simulate(&side(&a), &side(&b), Venue::HomeA, (0, 0), &mut rng);
                    goals += (o.goals_a + o.goals_b) as u32;
                    shots += (o.shots_a + o.shots_b) as u32;
                    xg += o.xg_a + o.xg_b;
                    n += 1;
                }
            }
            let g = goals as f32 / n as f32;
            let sh = shots as f32 / n as f32;
            let x = xg / n as f32;
            println!("League probe quality {quality}: {g:.2} goals, {sh:.1} shots, {x:.2} xG/match ({n} matches)");
            assert!(
                (1.8..3.8).contains(&g),
                "quality {quality}: {g:.2} goals/match"
            );
            assert!(
                (20.0..34.0).contains(&sh),
                "quality {quality}: {sh:.1} shots/match"
            );
            assert!(
                (g - x).abs() < 0.65,
                "quality {quality}: goals {g:.2}, xG {x:.2}"
            );
        }
    }

    #[test]
    fn defensive_actions_are_not_inflated() {
        // Guards the 443-tackles regression: crediting is gated, so no player
        // racks up an impossible pile over a season.
        let mut rng = Pcg64Mcg::new(654);
        let a = team(0, 60);
        let b = team(100, 60);
        let mut ti: std::collections::HashMap<(bool, usize), u32> =
            std::collections::HashMap::new();
        for _ in 0..38 {
            let o = simulate(&side(&a), &side(&b), Venue::Neutral, (0, 0), &mut rng);
            for s in &o.stats {
                *ti.entry((s.side_a, s.id)).or_insert(0) += (s.tackles + s.interceptions) as u32;
            }
        }
        let max = ti.values().copied().max().unwrap_or(0);
        assert!(
            max < 320,
            "top ball-winner {} tackles+interceptions over 38 games is inflated",
            max
        );
        assert!(max > 15, "defensive actions vanished ({} max)", max);
    }
}
