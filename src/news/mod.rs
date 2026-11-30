//! Newsroom: typed model, editor, text renderer, detectors and weekly publish.

pub mod cli;
pub mod detect;
pub mod edit;
pub mod model;
pub mod render;
#[cfg(test)]
mod tests;

pub use model::*;

/// Compile this round's stories into a published edition.
///
/// Idempotent per round: a second call for the same round does nothing, so it is
/// safe to call after every match and at end of week.
pub fn publish_week(state: &mut crate::GameState) {
    let Some(view) = detect::latest_round(&state.fixtures, state.club.id) else {
        return;
    };
    let round = view.round;
    if state.paper.is_published_for(state.season, round) {
        return;
    }

    let results = detect::results_for(&view, &state.league, state.club.id);
    let mut stories = std::mem::take(&mut state.paper.pending);
    stories.extend(detect::build_stories(state));

    let form = recent_form(state);
    let mood = edit::read_mood(&form, state.club.board_confidence);
    let number = state.paper.latest().map(|i| i.number + 1).unwrap_or(1);

    let issue = edit::compile(
        stories,
        &state.paper.issues,
        number,
        state.season,
        state.week,
        mood,
        results,
    );

    state.paper.publish(issue);
    state.paper.mark_published(state.season, round);
    state.paper.last_week = state.week;
    state.paper.last_board = state.club.board_confidence;
    state.paper.last_fan = state.club.fan_confidence;
}

/// The club's last six results as win flags, newest first.
fn recent_form(state: &crate::GameState) -> Vec<bool> {
    let mut played: Vec<&crate::model::Fixture> = state
        .fixtures
        .iter()
        .filter(|f| f.played && (f.home == state.club.id || f.away == state.club.id))
        .collect();
    played.sort_by(|a, b| b.round.cmp(&a.round));
    played
        .iter()
        .filter_map(|f| {
            let (scored, conceded) = if f.home == state.club.id {
                (f.home_goals, f.away_goals)
            } else {
                (f.away_goals, f.home_goals)
            };
            if scored == conceded {
                None
            } else {
                Some(scored > conceded)
            }
        })
        .take(6)
        .collect()
}
