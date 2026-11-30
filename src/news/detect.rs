use crate::model::{Club, ClubId, Fixture}; // Player removed
use crate::news::model::Kind;
use crate::news::model::{IssueResult, Story};

pub struct RoundView {
    pub round: u16,
    pub results: Vec<(u32 /*home*/, u32 /*away*/, u8, u8)>,
}

pub fn latest_round(fixtures: &[Fixture], club: ClubId) -> Option<RoundView> {
    // Find the highest round that has a played fixture involving the club.
    let mut rounds: Vec<u16> = fixtures
        .iter()
        .filter(|f| f.played && (f.home == club || f.away == club))
        .map(|f| f.round)
        .collect();
    rounds.sort();
    rounds.dedup();
    let round = *rounds.last()?;
    let results = fixtures
        .iter()
        .filter(|f| f.round == round)
        .map(|f| (f.home as u32, f.away as u32, f.home_goals, f.away_goals))
        .collect();
    Some(RoundView { round, results })
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum StreakKind {
    Unbeaten,
    Winless,
    CleanSheet,
}

pub fn streak(fixtures: &[Fixture], club: ClubId, want: StreakKind) -> u16 {
    // Collect this club's fixtures sorted newest first by round.
    let mut club_fixtures: Vec<&Fixture> = fixtures
        .iter()
        .filter(|f| f.played && (f.home == club || f.away == club))
        .collect();
    club_fixtures.sort_by(|a, b| b.round.cmp(&a.round));
    let mut run: u16 = 0;
    for f in club_fixtures {
        let (gf, ga) = if f.home == club {
            (f.home_goals, f.away_goals)
        } else {
            (f.away_goals, f.home_goals)
        };
        // Winless = no win (draw or loss)
        let ok = match want {
            StreakKind::Unbeaten => gf >= ga,
            StreakKind::Winless => gf <= ga,
            StreakKind::CleanSheet => ga == 0,
        };
        if ok {
            run += 1;
        } else {
            break;
        }
    }
    run
}

/// League position, rebuilt from played fixtures the same way the rest of the
/// career layer does it (`get_league_position`): the table lives in the fixture
/// list, not in the `Club` counters.
pub fn table_position(fixtures: &[Fixture], clubs: &[Club], club: ClubId) -> u8 {
    #[derive(Clone, Copy, Default)]
    struct Row {
        pts: u16,
        gf: u16,
        ga: u16,
    }
    let mut rows: Vec<(ClubId, Row)> = clubs.iter().map(|c| (c.id, Row::default())).collect();
    let idx = |rows: &Vec<(ClubId, Row)>, id: ClubId| rows.iter().position(|(cid, _)| *cid == id);
    for f in fixtures.iter().filter(|f| f.played) {
        if let Some(i) = idx(&rows, f.home) {
            rows[i].1.gf += f.home_goals as u16;
            rows[i].1.ga += f.away_goals as u16;
            rows[i].1.pts += match f.home_goals.cmp(&f.away_goals) {
                std::cmp::Ordering::Greater => 3,
                std::cmp::Ordering::Equal => 1,
                std::cmp::Ordering::Less => 0,
            };
        }
        if let Some(i) = idx(&rows, f.away) {
            rows[i].1.gf += f.away_goals as u16;
            rows[i].1.ga += f.home_goals as u16;
            rows[i].1.pts += match f.away_goals.cmp(&f.home_goals) {
                std::cmp::Ordering::Greater => 3,
                std::cmp::Ordering::Equal => 1,
                std::cmp::Ordering::Less => 0,
            };
        }
    }
    rows.sort_by(|a, b| {
        b.1.pts
            .cmp(&a.1.pts)
            .then((b.1.gf as i32 - b.1.ga as i32).cmp(&(a.1.gf as i32 - a.1.ga as i32)))
            .then(b.1.gf.cmp(&a.1.gf))
            .then(a.0.cmp(&b.0))
    });
    rows.iter()
        .position(|(cid, _)| *cid == club)
        .map(|i| (i + 1) as u8)
        .unwrap_or(0)
}

pub fn results_for(view: &RoundView, clubs: &[Club], club: ClubId) -> Vec<IssueResult> {
    let mut out = Vec::new();
    for (h, a, hg, ag) in &view.results {
        let (opponent, scored, conceded, home) = if *h == club as u32 {
            (*a, *hg, *ag, true)
        } else if *a == club as u32 {
            (*h, *ag, *hg, false)
        } else {
            continue;
        };
        let _ = clubs;
        out.push(IssueResult {
            opponent,
            scored,
            conceded,
            home,
        });
    }
    // Only include the club's own fixture result.
    out
}

pub fn build_stories(state: &crate::GameState) -> Vec<Story> {
    let mut stories: Vec<Story> = Vec::new();
    let club_id = state.club.id;
    let season = state.season;
    let week = state.week;

    // 1. Own result
    if let Some(view) = latest_round(&state.fixtures, club_id) {
        if let Some((h, a, hg, ag)) = view
            .results
            .iter()
            .find(|r| r.0 == club_id as u32 || r.1 == club_id as u32)
        {
            let home = *h == club_id as u32;
            let (scored, conceded) = if home { (*hg, *ag) } else { (*ag, *hg) };
            let opponent = if home { *a } else { *h };
            let kind = if scored > conceded {
                Kind::MatchWon
            } else if scored == conceded {
                Kind::MatchDrew
            } else {
                Kind::MatchLost
            };
            stories.push(
                Story::new(kind)
                    .at(club_id as u32)
                    .against(opponent)
                    .with(scored as i32, conceded as i32)
                    .at_home(home)
                    .in_season(season, week),
            );
        }

        // 2. Rival drama â€” biggest margin in round
        let mut best: Option<(u32, u32, u8, u8, i32)> = None; // winner, loser, gf, ga, margin
        for (h, a, hg, ag) in &view.results {
            let margin = (*hg as i32 - *ag as i32).abs();
            if margin >= 4 {
                let (winner, loser, gf, ga) = if *hg > *ag {
                    (*h, *a, *hg, *ag)
                } else {
                    (*a, *h, *ag, *hg)
                };
                if best.map(|b| margin > b.4).unwrap_or(true) {
                    best = Some((winner, loser, gf, ga, margin));
                }
            }
        }
        if let Some((winner, loser, gf, ga, _)) = best {
            let winner_rep = state
                .league
                .iter()
                .find(|c| c.id == winner as ClubId)
                .map(|c| c.reputation)
                .unwrap_or(50);
            let loser_rep = state
                .league
                .iter()
                .find(|c| c.id == loser as ClubId)
                .map(|c| c.reputation)
                .unwrap_or(50);
            let kind = if (winner_rep as i32) + 8 <= (loser_rep as i32) {
                Kind::Upset
            } else {
                Kind::Rout
            };
            stories.push(
                Story::new(kind)
                    .at(winner)
                    .against(loser)
                    .with(gf as i32, ga as i32)
                    .priority(Kind::Rout.base_priority() + 6)
                    .in_season(season, week),
            );
        }
    }

    // 3. Injuries
    for p in &state.club.squad {
        if let Some(pl) = state.players.iter().find(|x| x.id == *p) {
            if pl.injury_days > 0 {
                stories.push(
                    Story::new(Kind::Injury)
                        .at(club_id as u32)
                        .about(pl.id)
                        // `injury_days` is stored in days; the paper talks in weeks.
                        .with(((pl.injury_days + 6) / 7) as i32, 0)
                        .in_season(season, week),
                );
            }
            // 4. Suspensions
            if pl.suspension > 0 {
                stories.push(
                    Story::new(Kind::Suspension)
                        .at(club_id as u32)
                        .about(pl.id)
                        .with(pl.suspension as i32, 0)
                        .in_season(season, week),
                );
            }
        }
    }

    // 5. Streaks
    let milestones = [5u16, 10, 15, 20];
    let ub = streak(&state.fixtures, club_id, StreakKind::Unbeaten);
    if milestones.contains(&ub) {
        stories.push(
            Story::new(Kind::UnbeatenRun)
                .at(club_id as u32)
                .with(ub as i32, 0)
                .in_season(season, week),
        );
    }
    let wl = streak(&state.fixtures, club_id, StreakKind::Winless);
    if milestones.contains(&wl) {
        stories.push(
            Story::new(Kind::WinlessRun)
                .at(club_id as u32)
                .with(wl as i32, 0)
                .in_season(season, week),
        );
    }
    let cs = streak(&state.fixtures, club_id, StreakKind::CleanSheet);
    if milestones.contains(&cs) {
        stories.push(
            Story::new(Kind::CleanSheetRun)
                .at(club_id as u32)
                .with(cs as i32, 0)
                .in_season(season, week),
        );
    }

    // 6. Standing
    let pos = table_position(&state.fixtures, &state.league, club_id);
    let board_exp = state.club.board_expectation;
    if pos >= board_exp.saturating_add(6) {
        stories.push(
            Story::new(Kind::BoardExpectation)
                .at(club_id as u32)
                .with(pos as i32, board_exp as i32)
                .in_season(season, week),
        );
    }
    // board confidence delta
    let last_board = state.paper.last_board;
    let cur_board = state.club.board_confidence;
    if cur_board >= last_board.saturating_add(5) {
        stories.push(
            Story::new(Kind::BoardConfidenceUp)
                .at(club_id as u32)
                .in_season(season, week),
        );
    } else if last_board >= cur_board.saturating_add(5) {
        stories.push(
            Story::new(Kind::BoardConfidenceDown)
                .at(club_id as u32)
                .in_season(season, week),
        );
    }
    let last_fan = state.paper.last_fan;
    let cur_fan = state.club.fan_confidence;
    if cur_fan >= last_fan.saturating_add(5) {
        stories.push(
            Story::new(Kind::FanMoodUp)
                .at(club_id as u32)
                .in_season(season, week),
        );
    } else if last_fan >= cur_fan.saturating_add(5) {
        stories.push(
            Story::new(Kind::FanMoodDown)
                .at(club_id as u32)
                .in_season(season, week),
        );
    }

    stories
}
