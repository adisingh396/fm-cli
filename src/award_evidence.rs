//! Observable role work and decisive European performances. No player names,
//! reputation, attribute ratings, random mood, or positional shortlist quotas.
use crate::matchsim::{EventKind, MatchOutcome, MatchStats};
use crate::model::Position;
use serde::{Deserialize, Serialize};

/// Counters from possession/shot resolutions, never inferred from attributes.
/// Progression means a successful phase transition, not measured metres. Aerial
/// contests/clearances cover the set-piece deliveries this engine simulates.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Actions {
    pub progression_passes: u32,
    pub progression_carries: u32,
    pub pressure_passes_att: u32,
    pub pressure_passes_cmp: u32,
    pub take_on_challenges: u32,
    pub dribbled_past: u32,
    pub take_on_fouls: u32,
    pub aerial_contests: u32,
    pub aerial_won: u32,
    pub clearances: u32,
    pub blocks: u32,
    pub shots_faced: u32,
    pub goals_conceded: u32,
    /// Conditional scoring threat against a reference keeper. This is the
    /// simulation's own estimate, NOT Opta/FotMob post-shot xG (no placement).
    pub model_goal_threat: f32,
    pub xa: f32,
}

impl Actions {
    pub fn add(&mut self, other: &Self) {
        macro_rules! add { ($($f:ident),*) => {$(self.$f += other.$f;)*}; }
        add!(
            progression_passes,
            progression_carries,
            pressure_passes_att,
            pressure_passes_cmp,
            take_on_challenges,
            dribbled_past,
            take_on_fouls,
            aerial_contests,
            aerial_won,
            clearances,
            blocks,
            shots_faced,
            goals_conceded,
            model_goal_threat,
            xa
        );
    }

    pub fn goals_prevented(&self) -> f32 {
        self.model_goal_threat - self.goals_conceded as f32
    }
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct RoleRecord {
    pub apps: u32,
    pub minutes: u32,
    pub passes_att: u32,
    pub passes_cmp: u32,
    pub dribbles_att: u32,
    pub dribbles_cmp: u32,
    pub ball_wins: u32,
    pub saves: u32,
    pub clean_sheets: u32,
    pub actions: Actions,
}

impl RoleRecord {
    pub fn absorb(&mut self, s: &MatchStats) {
        self.apps += 1;
        self.minutes += s.minutes as u32;
        self.passes_att += s.passes_att as u32;
        self.passes_cmp += s.passes_cmp as u32;
        self.dribbles_att += s.dribbles_att as u32;
        self.dribbles_cmp += s.dribbles_cmp as u32;
        self.ball_wins += s.tackles as u32 + s.interceptions as u32;
        self.saves += s.saves as u32;
        self.clean_sheets += u32::from(s.clean_sheet);
        self.actions.add(&s.evidence);
    }
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct SeasonEvidence {
    pub club: RoleRecord,
    pub international: RoleRecord,
    pub ucl: EuropeanEvidence,
}

/// A bounded season contribution rather than a per-90 prize for a substitute
/// cameo. Efficiency is earned over observed attempts, never absence of duels.
pub fn role_components(
    position: Position,
    r: &RoleRecord,
    international: bool,
) -> Vec<(&'static str, String, f32)> {
    let mut parts = Vec::new();
    if r.minutes == 0 {
        return parts;
    }
    let exposure = (r.minutes as f32 / 2700.0).min(1.35);
    let a = &r.actions;
    let pass_rate = r.passes_cmp as f32 / r.passes_att.max(1) as f32;
    let dribble_rate = r.dribbles_cmp as f32 / r.dribbles_att.max(1) as f32;
    let label = |club, intl| if international { intl } else { club };
    if position == Position::MID {
        let pressure_rate = a.pressure_passes_cmp as f32 / a.pressure_passes_att.max(1) as f32;
        // The contest engine's even matchup succeeds around one half of the
        // time. Routine possession volume must not become a positional grant.
        let pass_quality = ((pressure_rate - 0.50) / 0.20).clamp(0.0, 1.0);
        let progression = (a.progression_passes as f32 * 0.18 * pass_quality
            + a.progression_carries as f32 * 0.8 * dribble_rate)
            .min(125.0 * exposure);
        parts.push((label("Club midfield progression", "International midfield progression"),
            format!("min({} phase-progressing passes × 0.18 × clamp((contested completion {:.6}−0.50)/0.20,0,1) + {} phase-progressing carries × 0.8 × take-on success {:.6}, 125 × exposure {:.6}); not distance-defined progression", a.progression_passes, pressure_rate, a.progression_carries, dribble_rate, exposure), progression));
        let pressure_quality = ((pressure_rate - 0.50) / 0.22).clamp(0.0, 1.0);
        let pressure =
            (a.pressure_passes_cmp as f32 * 0.16 * pressure_quality).min(75.0 * exposure);
        parts.push((label("Club passing under pressure", "International passing under pressure"),
            format!("min({} contested passes completed × 0.16 × clamp(({}/{}−0.50)/0.22,0,1), 75 × exposure {:.6})", a.pressure_passes_cmp, a.pressure_passes_cmp, a.pressure_passes_att.max(1), exposure), pressure));
        let retention = (r.passes_cmp as f32 * 0.018 * ((pass_rate - 0.70) / 0.20).clamp(0.0, 1.0)
            + r.dribbles_cmp as f32 * 0.7 * dribble_rate)
            .min(75.0 * exposure);
        parts.push((label("Club ball retention", "International ball retention"),
            format!("min({} completed passes × 0.018 × clamp((pass completion {:.6}−0.70)/0.20,0,1) + {} successful take-ons × 0.7 × take-on success {:.6}, 75 × exposure {:.6})", r.passes_cmp, pass_rate, r.dribbles_cmp, dribble_rate, exposure), retention));
        let recovery = (r.ball_wins as f32 * 0.25).min(55.0 * exposure);
        parts.push((label("Club midfield recoveries", "International midfield recoveries"),
            format!("min({} tackles + interceptions × 0.25, 55 × exposure {:.6}); additional to shared ball-winning component", r.ball_wins, exposure), recovery));
    }
    if position == Position::DEF {
        let interventions =
            (r.ball_wins as f32 * 0.38 + a.blocks as f32 * 0.9 + a.clearances as f32 * 0.14)
                .min(115.0 * exposure);
        parts.push((label("Club defensive interventions", "International defensive interventions"),
            format!("min({} ball wins × 0.38 + {} blocks × 0.9 + {} set-piece clearances × 0.14, 115 × exposure {:.6}); clearance subset of aerial wins, not a separate duel", r.ball_wins, a.blocks, a.clearances, exposure), interventions));
        let duel_rate = a
            .take_on_challenges
            .saturating_sub(a.dribbled_past + a.take_on_fouls) as f32
            / a.take_on_challenges.max(1) as f32;
        let duels =
            ((duel_rate - 0.30).max(0.0) * 220.0 * (a.take_on_challenges as f32 / 50.0).min(1.0))
                .min(110.0 * exposure);
        parts.push((label("Club one-on-one defending", "International one-on-one defending"),
            format!("min(max(({}−{} beaten−{} fouls)/{}−0.30,0) × 220 × min({}/50,1), 110 × exposure {:.6}); no challenges earns zero", a.take_on_challenges, a.dribbled_past, a.take_on_fouls, a.take_on_challenges.max(1), a.take_on_challenges, exposure), duels));
        let aerial_rate = a.aerial_won as f32 / a.aerial_contests.max(1) as f32;
        let aerials = (a.aerial_won as f32 * 0.3
            + (aerial_rate - 0.5).max(0.0) * 70.0 * (a.aerial_contests as f32 / 50.0).min(1.0))
        .min(80.0 * exposure);
        parts.push((label("Club aerial defending", "International aerial defending"),
            format!("min({} set-piece aerial wins × 0.3 + max({}/{}−0.5,0) × 70 × min({}/50,1), 80 × exposure {:.6}); set-piece contests only", a.aerial_won, a.aerial_won, a.aerial_contests.max(1), a.aerial_contests, exposure), aerials));
        let distribution = (a.progression_passes as f32 * 0.08
            + r.passes_cmp as f32 * 0.012 * pass_rate)
            .min(60.0 * exposure);
        parts.push((label("Club defensive distribution", "International defensive distribution"),
            format!("min({} phase-progressing passes × 0.08 + {} completed passes × 0.012 × completion {:.6}, 60 × exposure {:.6})", a.progression_passes, r.passes_cmp, pass_rate, exposure), distribution));
    }
    if position == Position::GK && a.shots_faced > 0 {
        let prevented = (a.goals_prevented() * 20.0).clamp(-180.0 * exposure, 180.0 * exposure);
        parts.push((label("Club goalkeeper prevention", "International goalkeeper prevention"),
            format!("clamp((simulation conditional goal threat {:.6} − {} conceded) × 20, ±180 × exposure {:.6}); model estimate, not FotMob/Opta post-shot xG", a.model_goal_threat, a.goals_conceded, exposure), prevented));
        let save_rate = r.saves as f32 / a.shots_faced as f32;
        let save_quality = ((save_rate - 0.60) / 0.18).clamp(0.0, 1.0);
        let reliable =
            save_quality.powi(2) * 220.0 * exposure * (a.shots_faced as f32 / 100.0).min(1.0);
        parts.push((label("Club goalkeeper save reliability", "International goalkeeper save reliability"),
            format!("clamp(({} saves / {} shots faced − 0.60)/0.18,0,1)² × 220 × exposure {:.6} × min({}/100,1); workload alone earns nothing", r.saves, a.shots_faced, exposure, a.shots_faced), reliable));
    }
    // xA measures the quality of shots actually supplied, not the team-mate's
    // finishing. The existing assist/big-chance components remain inspectable.
    if position != Position::GK {
        let supply = (a.xa * 1.3).min(45.0 * exposure);
        parts.push((
            label(
                "Club expected chance supply",
                "International expected chance supply",
            ),
            format!(
                "min({:.6} xA (sum of team-mate shot xG) × 1.3, 45 × exposure {:.6})",
                a.xa, exposure
            ),
            supply,
        ));
    }
    parts
}

pub fn non_scoring_influence(s: &MatchStats, position: Position) -> f32 {
    if s.minutes == 0 {
        return 0.0;
    }
    let mut record = RoleRecord::default();
    record.absorb(s);
    let score: f32 = role_components(position, &record, false)
        .iter()
        .map(|p| p.2)
        .sum();
    // A full game with sustained, efficient role work can supply the same
    // influence evidence as direct goal involvement; a cameo cannot.
    (score.max(0.0) / (s.minutes as f32 / 90.0 * 9.0).max(1.0)).min(1.0)
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct EuropeanEvidence {
    pub apps: u32,
    pub minutes: u32,
    pub knockout_goals: u32,
    pub knockout_assists: u32,
    pub weighted_goals: f32,
    pub weighted_assists: f32,
    pub technical_impact: f32,
    pub decisive_nights: f32,
    pub evidence: Vec<String>,
}

/// `stage`: 0 league phase, 1 play-off/R16, 2 QF, 3 SF, 4 final.
/// `settling`: only the second leg (or single-leg final) can settle a tie.
/// Opponent strength discounts weaker opposition without erasing achievement.
pub fn european_lines(
    outcome: &MatchOutcome,
    stage: u8,
    settling: bool,
    aggregate_before: (u8, u8),
    opponent_strength: (f32, f32),
) -> Vec<(usize, EuropeanEvidence)> {
    let round = match stage {
        1 => 1.0,
        2 => 1.5,
        3 => 2.0,
        4 => 3.0,
        _ => 0.0,
    };
    let final_score = (
        aggregate_before.0 as u16 + outcome.goals_a as u16,
        aggregate_before.1 as u16 + outcome.goals_b as u16,
    );
    let mut goal_events: Vec<_> = outcome
        .events
        .iter()
        .filter(|e| {
            matches!(
                e.kind,
                EventKind::Goal | EventKind::Penalty | EventKind::SetPiece
            )
        })
        .collect();
    goal_events.sort_by_key(|e| e.minute);
    let complete = goal_events.iter().filter(|e| e.side_a).count() == outcome.goals_a as usize
        && goal_events.iter().filter(|e| !e.side_a).count() == outcome.goals_b as usize;
    outcome.stats.iter().map(|s| {
        let quality = ((if s.side_a { opponent_strength.1 } else { opponent_strength.0 } - 50.0) / 35.0).clamp(0.65, 1.20);
        let mut e = EuropeanEvidence { apps: 1, minutes: s.minutes as u32,
            knockout_goals: if stage > 0 { s.goals as u32 } else { 0 },
            knockout_assists: if stage > 0 { s.assists as u32 } else { 0 },
            weighted_goals: s.goals as f32 * round * quality,
            weighted_assists: s.assists as f32 * round * quality,
            ..Default::default() };
        // Only the decisive aggregate goal; not every goal in a victory and
        // never an away-goals fiction. No claim from an incomplete event log.
        if settling && stage > 0 && complete && final_score.0 != final_score.1 {
            let winner_a = final_score.0 > final_score.1;
            let threshold = if winner_a { final_score.1 } else { final_score.0 } + 1;
            let mut scored = if winner_a { aggregate_before.0 as u16 } else { aggregate_before.1 as u16 };
            for event in &goal_events {
                if event.side_a != winner_a { continue; }
                scored += 1;
                if scored != threshold || s.side_a != winner_a { continue; }
                let factor = if event.actor == s.id { 1.0 }
                    else if event.assist == Some(s.id) { 0.65 } else { 0.0 };
                if factor == 0.0 { continue; }
                let base = match stage { 4 => 70.0, 3 => 40.0, 2 => 32.0, _ => 18.0 };
                let late = if event.minute >= 80 { 14.0 } else { 0.0 };
                let points = (base + late) * factor * quality;
                e.decisive_nights += points;
                e.evidence.push(format!("stage {} {} at {} min: decisive {} score {}-{}, ({} round + {} late) × {} involvement × {:.6} opponent = {:.6}", stage,
                    if factor == 1.0 { "goal" } else { "assist" }, event.minute,
                    if stage == 4 { "final" } else { "aggregate" }, final_score.0, final_score.1,
                    base, late, factor, quality, points));
            }
        }
        (s.id, e)
    }).collect()
}

impl EuropeanEvidence {
    pub fn add(&mut self, other: &Self) {
        self.apps += other.apps;
        self.minutes += other.minutes;
        self.knockout_goals += other.knockout_goals;
        self.knockout_assists += other.knockout_assists;
        self.weighted_goals += other.weighted_goals;
        self.weighted_assists += other.weighted_assists;
        self.technical_impact += other.technical_impact;
        self.decisive_nights += other.decisive_nights;
        self.evidence.extend(other.evidence.iter().cloned());
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::matchsim::Event;

    fn sum(pos: Position, r: &RoleRecord) -> f32 {
        role_components(pos, r, false).iter().map(|x| x.2).sum()
    }

    #[test]
    fn technical_midfielder_has_a_non_scoring_award_case() {
        let mut r = RoleRecord {
            apps: 40,
            minutes: 3300,
            passes_att: 2750,
            passes_cmp: 2450,
            dribbles_att: 120,
            dribbles_cmp: 95,
            ball_wins: 125,
            ..Default::default()
        };
        r.actions = Actions {
            progression_passes: 260,
            progression_carries: 70,
            pressure_passes_att: 460,
            pressure_passes_cmp: 310,
            xa: 7.0,
            ..Default::default()
        };
        assert!(sum(Position::MID, &r) > 230.0);
        let mut empty = r.clone();
        empty.actions = Actions::default();
        empty.passes_cmp = 0;
        empty.dribbles_cmp = 0;
        empty.ball_wins = 0;
        assert_eq!(sum(Position::MID, &empty), 0.0);
        // More safe recycling at worse completion does not beat efficient
        // advancement just because the attempted-pass column is bigger.
        let mut recycler = r.clone();
        recycler.passes_att = 5000;
        recycler.passes_cmp = 3500;
        recycler.actions.progression_passes = 40;
        recycler.actions.progression_carries = 0;
        recycler.actions.pressure_passes_cmp = 100;
        assert!(sum(Position::MID, &r) > sum(Position::MID, &recycler));
    }

    #[test]
    fn routine_midfield_volume_is_not_an_automatic_elite_season() {
        let mut r = RoleRecord {
            apps: 40,
            minutes: 3600,
            passes_att: 2600,
            passes_cmp: 2100,
            dribbles_att: 100,
            dribbles_cmp: 50,
            ball_wins: 100,
            ..Default::default()
        };
        r.actions = Actions {
            progression_passes: 440,
            progression_carries: 50,
            pressure_passes_att: 800,
            pressure_passes_cmp: 440,
            xa: 5.0,
            ..Default::default()
        };
        assert!(sum(Position::MID, &r) < 200.0);
        let parts = role_components(Position::MID, &r, false);
        assert!(
            parts
                .iter()
                .find(|p| p.0 == "Club midfield progression")
                .unwrap()
                .2
                < 45.0
        );
        assert!(
            parts
                .iter()
                .find(|p| p.0 == "Club passing under pressure")
                .unwrap()
                .2
                < 20.0
        );
    }

    #[test]
    fn defender_needs_won_contests_not_absence_of_attempts() {
        let mut r = RoleRecord {
            apps: 42,
            minutes: 3600,
            ball_wins: 90,
            passes_att: 2600,
            passes_cmp: 2350,
            ..Default::default()
        };
        r.actions = Actions {
            take_on_challenges: 65,
            dribbled_past: 3,
            aerial_contests: 180,
            aerial_won: 140,
            clearances: 140,
            blocks: 30,
            progression_passes: 100,
            ..Default::default()
        };
        assert!(sum(Position::DEF, &r) > 235.0);
        let mut beaten = r.clone();
        beaten.actions.dribbled_past = 50;
        assert!(sum(Position::DEF, &r) > sum(Position::DEF, &beaten) + 50.0);
        let mut fouler = r.clone();
        fouler.actions.take_on_fouls = 50;
        assert!(sum(Position::DEF, &r) > sum(Position::DEF, &fouler) + 50.0);
        let empty = RoleRecord {
            minutes: 3600,
            ..Default::default()
        };
        assert_eq!(sum(Position::DEF, &empty), 0.0);
    }

    #[test]
    fn keeper_workload_is_not_a_proxy_for_shot_stopping_quality() {
        let mut excellent = RoleRecord {
            apps: 40,
            minutes: 3600,
            saves: 96,
            ..Default::default()
        };
        excellent.actions = Actions {
            shots_faced: 120,
            goals_conceded: 24,
            model_goal_threat: 36.0,
            ..Default::default()
        };
        let mut busy = excellent.clone();
        busy.saves = 160;
        busy.actions = Actions {
            shots_faced: 280,
            goals_conceded: 120,
            model_goal_threat: 106.0,
            ..Default::default()
        };
        assert!(sum(Position::GK, &excellent) > 180.0);
        assert!(sum(Position::GK, &busy) < 0.0);
        assert_eq!(
            sum(
                Position::GK,
                &RoleRecord {
                    minutes: 3600,
                    ..Default::default()
                }
            ),
            0.0
        );
    }

    #[test]
    fn cameos_cannot_win_a_full_season_rate_award() {
        let mut r = RoleRecord {
            apps: 1,
            minutes: 5,
            passes_att: 5000,
            passes_cmp: 5000,
            ball_wins: 300,
            ..Default::default()
        };
        r.actions = Actions {
            progression_passes: 500,
            progression_carries: 50,
            pressure_passes_att: 500,
            pressure_passes_cmp: 500,
            xa: 30.0,
            ..Default::default()
        };
        assert!(sum(Position::MID, &r) < 1.0);
    }

    fn final_outcome() -> MatchOutcome {
        MatchOutcome {
            goals_a: 3,
            goals_b: 1,
            stats: vec![
                MatchStats {
                    id: 1,
                    side_a: true,
                    minutes: 90,
                    goals: 1,
                    ..Default::default()
                },
                MatchStats {
                    id: 2,
                    side_a: true,
                    minutes: 90,
                    goals: 1,
                    assists: 1,
                    ..Default::default()
                },
            ],
            events: vec![
                Event {
                    minute: 10,
                    side_a: true,
                    kind: EventKind::Goal,
                    actor: 2,
                    assist: None,
                },
                Event {
                    minute: 20,
                    side_a: false,
                    kind: EventKind::Goal,
                    actor: 20,
                    assist: None,
                },
                Event {
                    minute: 59,
                    side_a: true,
                    kind: EventKind::Goal,
                    actor: 1,
                    assist: Some(2),
                },
                Event {
                    minute: 80,
                    side_a: true,
                    kind: EventKind::Goal,
                    actor: 3,
                    assist: None,
                },
            ],
            ..Default::default()
        }
    }

    #[test]
    fn final_decisive_goal_and_assist_are_earned_from_complete_events() {
        let o = final_outcome();
        let lines = european_lines(&o, 4, true, (0, 0), (85.0, 85.0));
        assert_eq!(lines[0].1.decisive_nights, 70.0);
        assert!((lines[1].1.decisive_nights - 45.5).abs() < 0.0001);
        assert_eq!(lines[0].1.weighted_goals, 3.0);
        let mut renamed = o.clone();
        for s in &mut renamed.stats {
            s.id += 100;
        }
        for e in &mut renamed.events {
            e.actor += 100;
            e.assist = e.assist.map(|i| i + 100);
        }
        let other = european_lines(&renamed, 4, true, (0, 0), (85.0, 85.0));
        assert_eq!(other[0].1.decisive_nights, lines[0].1.decisive_nights);
    }

    #[test]
    fn no_clutch_claim_from_incomplete_ticker_first_leg_or_level_aggregate() {
        let mut o = final_outcome();
        o.events.pop();
        assert_eq!(
            european_lines(&o, 4, true, (0, 0), (85.0, 85.0))[0]
                .1
                .decisive_nights,
            0.0
        );
        let o = final_outcome();
        assert_eq!(
            european_lines(&o, 2, false, (0, 0), (85.0, 85.0))[0]
                .1
                .decisive_nights,
            0.0
        );
        assert_eq!(
            european_lines(&o, 2, true, (0, 2), (85.0, 85.0))[0]
                .1
                .decisive_nights,
            0.0
        );
    }
}
