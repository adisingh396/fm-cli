//! Terminal rendering of the club newspaper: masthead, mood, results strip and
//! the desks of a published edition.

use crate::news::model::*;
use crate::news::render::{body, headline, Ctx};
use crate::{press_enter, print_header, stdin_line, GameState};

/// Resolves story ids back to names for the terminal.
pub struct GameCtx<'a>(pub &'a GameState);

impl Ctx for GameCtx<'_> {
    fn club(&self, id: u32) -> String {
        if self.0.club.id == id {
            return self.0.club.name.clone();
        }
        self.0
            .league
            .iter()
            .find(|c| c.id == id)
            .map(|c| c.name.clone())
            .unwrap_or_else(|| "the club".to_string())
    }

    fn player(&self, id: u32) -> String {
        self.0
            .players
            .iter()
            .chain(self.0.scouted.iter())
            .find(|p| p.id == id)
            .map(|p| p.name.clone())
            .unwrap_or_else(|| "the player".to_string())
    }

    fn comp(&self, id: u32) -> String {
        self.0
            .league
            .iter()
            .find(|c| c.id == id)
            .map(|c| c.league.clone())
            .unwrap_or_else(|| self.0.club.league.clone())
    }
}

const DESK_ORDER: [Desk; 7] = [
    Desk::Pitch,
    Desk::Market,
    Desk::Squad,
    Desk::Dugout,
    Desk::Fans,
    Desk::Academy,
    Desk::Ledger,
];

pub fn show(state: &GameState) {
    let cx = GameCtx(state);
    let mut idx: usize = 0;
    loop {
        print_header("NEWSPAPER");
        let issues = &state.paper.issues;
        let Some(issue) = issues.get(idx) else {
            println!("  No edition published yet this week.\n");
            for line in state.news.iter().rev().take(12) {
                println!("  {}", line);
            }
            press_enter();
            return;
        };

        println!("  {}   ·   EDITION {}", state.paper.name(), issue.number);
        println!("  Season {}   Week {}", issue.season, issue.week);
        println!("  {}", issue.mood.label());
        if let Some(lead) = issue.lead() {
            println!();
            wrap(&headline(lead, &cx), "  ", "  ");
        }

        if !issue.results.is_empty() {
            println!("  ───────────────────────────────────────────────────────────");
            for r in &issue.results {
                let venue = if r.home { "H" } else { "A" };
                println!(
                    "  {}-{} v {} ({})",
                    r.scored,
                    r.conceded,
                    cx.club(r.opponent),
                    venue
                );
            }
        }

        for desk in DESK_ORDER {
            let stories: Vec<&Story> = issue
                .stories
                .iter()
                .filter(|s| Desk::of(s.kind) == desk)
                .collect();
            if stories.is_empty() {
                continue;
            }
            println!();
            println!("  ── {} ──", desk.label());
            for story in stories {
                println!();
                wrap(&headline(story, &cx), "  ", "    ");
                if let Some(text) = body(story, &cx) {
                    wrap(&text, "      ", "      ");
                }
            }
        }

        println!("\n  [p] older   [n] newer   [q] back");
        let cmd = stdin_line().trim().to_lowercase();
        match cmd.as_str() {
            "p" => {
                if idx + 1 < issues.len() {
                    idx += 1;
                }
            }
            "n" => idx = idx.saturating_sub(1),
            _ => return,
        }
    }
}

/// Print `text` wrapped at 78 columns, with `first`/`rest` prefixes.
fn wrap(text: &str, first: &str, rest: &str) {
    let width = 78usize;
    let indent = |p: &str| -> usize { p.chars().count() };
    let mut line = String::new();
    let mut prefix = first;
    for word in text.split_whitespace() {
        let candidate = if line.is_empty() {
            word.len()
        } else {
            line.len() + 1 + word.len()
        };
        if candidate + indent(prefix) > width && !line.is_empty() {
            println!("{}{}", prefix, line);
            prefix = rest;
            line = word.to_string();
        } else {
            if !line.is_empty() {
                line.push(' ');
            }
            line.push_str(word);
        }
    }
    if !line.is_empty() {
        println!("{}{}", prefix, line);
    }
}
