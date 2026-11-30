use super::model::*;

pub const MEMORY_ISSUES: usize = 3;
pub const MAX_PER_DESK: usize = 4;
pub const MAX_PER_PLAYER: usize = 3;
pub const MAX_STORIES: usize = 12;

pub fn compile(
    pending: Vec<Story>,
    recent: &[Issue],
    number: u32,
    season: u16,
    week: u8,
    mood: Mood,
    results: Vec<IssueResult>,
) -> Issue {
    // 1. Fee/rating gates.
    let mut stories: Vec<Story> = pending
        .into_iter()
        .filter(|s| !(s.kind.quotes_fee() && s.money == 0))
        .filter(|s| !(s.kind.quotes_rating() && s.a == 0))
        .collect();

    // 2. Dedup window: drop non-recurring stories whose (kind, player) pair
    // already appears in any of the first MEMORY_ISSUES recent issues.
    let recent_slice = &recent[..recent.len().min(MEMORY_ISSUES)];
    let mut seen: Vec<(Kind, u32)> = Vec::new();
    for issue in recent_slice {
        for s in &issue.stories {
            if s.player != 0 {
                seen.push((s.kind, s.player));
            }
        }
    }
    stories.retain(|s| {
        if s.player == 0 || s.kind.recurring() {
            true
        } else {
            !seen.contains(&(s.kind, s.player))
        }
    });

    // 3. Sort by priority desc (stable).
    stories.sort_by(|a, b| b.priority.cmp(&a.priority));

    // 4. Walk in order, apply caps.
    let mut kept: Vec<Story> = Vec::new();
    let mut desk_counts: [usize; 7] = [0; 7];
    let mut player_counts: Vec<(u32, usize)> = Vec::new();
    for s in stories {
        let desk = Desk::of(s.kind);
        let desk_idx = desk_rank(desk);
        if desk_counts[desk_idx] >= MAX_PER_DESK {
            continue;
        }
        if s.player != 0 {
            let pc = player_counts
                .iter()
                .find(|(p, _)| *p == s.player)
                .map(|(_, c)| *c)
                .unwrap_or(0);
            if pc >= MAX_PER_PLAYER {
                continue;
            }
        }
        if kept.len() >= MAX_STORIES {
            continue;
        }
        desk_counts[desk_idx] += 1;
        if s.player != 0 {
            if let Some(entry) = player_counts.iter_mut().find(|(p, _)| *p == s.player) {
                entry.1 += 1;
            } else {
                player_counts.push((s.player, 1));
            }
        }
        kept.push(s);
    }

    // 5. Sort kept by desk order, preserving priority order within a desk.
    kept.sort_by_key(|s| desk_rank(Desk::of(s.kind)));

    Issue {
        number,
        season,
        week,
        mood,
        stories: kept,
        results,
    }
}

fn desk_rank(desk: Desk) -> usize {
    match desk {
        Desk::Pitch => 0,
        Desk::Market => 1,
        Desk::Squad => 2,
        Desk::Dugout => 3,
        Desk::Fans => 4,
        Desk::Academy => 5,
        Desk::Ledger => 6,
    }
}

pub fn read_mood(recent_form: &[bool], board_confidence: u8) -> Mood {
    let wins: usize = recent_form.iter().take(6).filter(|&&x| x).count();
    if wins >= 5 {
        Mood::Triumph
    } else if wins >= 3 {
        Mood::Upbeat
    } else if wins <= 0 && board_confidence < 45 {
        Mood::Crisis
    } else if wins <= 1 {
        Mood::Uneasy
    } else {
        Mood::Steady
    }
}
