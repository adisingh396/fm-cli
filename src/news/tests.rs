use super::edit::*;
use super::model::*;
use super::render::*;

struct StubCtx;
impl Ctx for StubCtx {
    fn club(&self, _id: u32) -> String {
        "Testville FC".to_string()
    }
    fn player(&self, _id: u32) -> String {
        "A Player".to_string()
    }
    fn comp(&self, _id: u32) -> String {
        "Test League".to_string()
    }
}

#[test]
fn compile_respects_caps() {
    let mut pending = Vec::new();
    for i in 0..50u32 {
        pending.push(
            Story::new(Kind::MatchWon)
                .at(1)
                .about(i + 1)
                .with(2, 0)
                .priority(60),
        );
    }
    let issue = compile(pending, &[], 1, 1, 1, Mood::Steady, vec![]);
    assert!(issue.stories.len() <= MAX_STORIES);
    // per-desk cap
    let pitch = issue
        .stories
        .iter()
        .filter(|s| Desk::of(s.kind) == Desk::Pitch)
        .count();
    assert!(pitch <= MAX_PER_DESK);
    // per-player cap
    for p in 1u32..=50 {
        let c = issue.stories.iter().filter(|s| s.player == p).count();
        assert!(c <= MAX_PER_PLAYER);
    }
}

#[test]
fn dedup_window_blocks_repeat_nonrecurring() {
    let story = Story::new(Kind::SigningIn)
        .at(1)
        .about(7)
        .fee(1_000_000)
        .with(0, 0);
    let mut recent_issue = Issue::default();
    recent_issue.stories.push(story.clone());
    let recent = vec![recent_issue];
    // non-recurring SigningIn repeated -> dropped
    let pending = vec![story.clone()];
    let issue = compile(pending, &recent, 2, 1, 2, Mood::Steady, vec![]);
    assert!(
        issue.stories.is_empty(),
        "repeated signing should be deduped"
    );

    // recurring story repeated -> allowed
    let rec = Story::new(Kind::MatchWon).at(1).about(9).with(2, 0);
    let mut ri = Issue::default();
    ri.stories.push(rec.clone());
    let recent2 = vec![ri];
    let issue2 = compile(vec![rec.clone()], &recent2, 3, 1, 3, Mood::Steady, vec![]);
    assert_eq!(issue2.stories.len(), 1, "recurring story should pass dedup");
}

#[test]
fn fee_and_rating_gates() {
    let zero_fee = Story::new(Kind::SigningIn).at(1).about(2).fee(0);
    let zero_rating = Story::new(Kind::MatchWon).at(1).about(3).with(0, 1);
    let ok_fee = Story::new(Kind::SigningIn).at(1).about(4).fee(500_000);
    let ok_rating = Story::new(Kind::MatchWon).at(1).about(5).with(2, 1);
    let issue = compile(
        vec![zero_fee, zero_rating, ok_fee, ok_rating],
        &[],
        1,
        1,
        1,
        Mood::Steady,
        vec![],
    );
    assert_eq!(issue.stories.len(), 2);
    for s in &issue.stories {
        assert!(!(s.kind.quotes_fee() && s.money == 0));
        assert!(!(s.kind.quotes_rating() && s.a == 0));
    }
}

#[test]
fn desk_ordering() {
    let pending = vec![
        Story::new(Kind::FinanceMilestone).at(1).fee(1_000_000),
        Story::new(Kind::MatchWon).at(1).with(2, 0),
        Story::new(Kind::Injury).at(1).about(2).with(2, 0),
        Story::new(Kind::SigningIn).at(1).about(3).fee(1_000_000),
    ];
    let issue = compile(pending, &[], 1, 1, 1, Mood::Steady, vec![]);
    let ranks: Vec<usize> = issue
        .stories
        .iter()
        .map(|s| match Desk::of(s.kind) {
            Desk::Pitch => 0,
            Desk::Market => 1,
            Desk::Squad => 2,
            Desk::Dugout => 3,
            Desk::Fans => 4,
            Desk::Academy => 5,
            Desk::Ledger => 6,
        })
        .collect();
    for w in ranks.windows(2) {
        assert!(w[0] <= w[1], "desks must be in order");
    }
}

#[test]
fn read_mood_thresholds() {
    assert_eq!(
        read_mood(&[true, true, true, true, true, true], 50),
        Mood::Triumph
    );
    assert_eq!(
        read_mood(&[true, true, true, false, false, false], 50),
        Mood::Upbeat
    );
    assert_eq!(
        read_mood(&[false, false, false, false, false, false], 30),
        Mood::Crisis
    );
    assert_eq!(
        read_mood(&[true, false, false, false, false, false], 50),
        Mood::Uneasy
    );
    assert_eq!(
        read_mood(&[true, true, false, false, false, false], 50),
        Mood::Steady
    );
}

#[test]
fn serde_roundtrip_newsroom() {
    let mut nr = Newsroom::new(42);
    let mut issue = Issue::default();
    issue.number = 7;
    issue.season = 3;
    issue.week = 12;
    issue.mood = Mood::Upbeat;
    issue
        .stories
        .push(Story::new(Kind::MatchWon).at(42).with(2, 1));
    issue.results.push(IssueResult {
        opponent: 99,
        scored: 2,
        conceded: 1,
        home: true,
    });
    nr.publish(issue.clone());
    nr.note(Story::new(Kind::Injury).at(42).about(5).with(3, 0));
    nr.mark_published(3, 12);

    let json = serde_json::to_string(&nr).unwrap();
    let back: Newsroom = serde_json::from_str(&json).unwrap();
    assert_eq!(back, nr);
    assert_eq!(back.latest().unwrap().number, 7);
    assert_eq!(back.pending.len(), 1);
    assert!(back.is_published_for(3, 12));
}

#[test]
fn render_smoke_all_kinds() {
    let cx = StubCtx;
    let all = [
        Kind::MatchWon,
        Kind::MatchDrew,
        Kind::MatchLost,
        Kind::Upset,
        Kind::Rout,
        Kind::HatTrick,
        Kind::UnbeatenRun,
        Kind::WinlessRun,
        Kind::CleanSheetRun,
        Kind::LeagueTitle,
        Kind::CupWin,
        Kind::CupFinal,
        Kind::Promotion,
        Kind::Relegation,
        Kind::GoldenBoot,
        Kind::BallonDOr,
        Kind::SigningIn,
        Kind::PlayerSold,
        Kind::ContractRenewal,
        Kind::PlayerReleased,
        Kind::LoanIn,
        Kind::LoanOut,
        Kind::LoanRecall,
        Kind::BuyOptionExercised,
        Kind::WindowOpens,
        Kind::WindowShuts,
        Kind::DeadlineDay,
        Kind::RecordSigning,
        Kind::Injury,
        Kind::InjuryReturn,
        Kind::Suspension,
        Kind::RedCard,
        Kind::TrainingGain,
        Kind::PositionRetrain,
        Kind::ManagerSack,
        Kind::ManagerAppointed,
        Kind::BoardConfidenceUp,
        Kind::BoardConfidenceDown,
        Kind::BoardExpectation,
        Kind::StaffHired,
        Kind::StaffLeft,
        Kind::FanMoodUp,
        Kind::FanMoodDown,
        Kind::YouthIntake,
        Kind::ScoutAssignment,
        Kind::ScoutReport,
        Kind::FinanceMilestone,
    ];
    for k in all {
        let mut s = Story::new(k)
            .at(1)
            .about(2)
            .against(3)
            .with(2, 1)
            .fee(1_000_000);
        s.other = 3;
        let h = headline(&s, &cx);
        assert!(!h.is_empty(), "headline empty for {:?}", k);
        assert!(
            !h.contains('{') && !h.contains('}'),
            "headline has braces for {:?}",
            k
        );
        let _ = body(&s, &cx);
    }
}

// ── Detector helpers ─────────────────────────────────────────────────────────

mod detect_tests {
    use super::super::detect::*;
    use crate::model::{ClubId, Fixture};

    fn fx(round: u16, home: ClubId, away: ClubId, hg: u8, ag: u8) -> Fixture {
        Fixture {
            round,
            home,
            away,
            played: true,
            home_goals: hg,
            away_goals: ag,
        }
    }

    fn pending(round: u16, home: ClubId, away: ClubId) -> Fixture {
        let mut f = fx(round, home, away, 0, 0);
        f.played = false;
        f
    }

    #[test]
    fn latest_round_ignores_unplayed_and_earlier_rounds() {
        let fixtures = vec![fx(1, 1, 2, 2, 0), pending(2, 1, 3), fx(3, 4, 5, 1, 1)];
        let view = latest_round(&fixtures, 1).expect("club 1 has a played fixture");
        assert_eq!(view.round, 1);
        assert_eq!(view.results.len(), 1);
        assert!(latest_round(&fixtures, 9).is_none());
    }

    #[test]
    fn streak_counts_backwards_from_latest() {
        let fixtures = vec![
            fx(1, 1, 2, 3, 0),
            fx(2, 3, 1, 0, 2),
            fx(3, 1, 4, 2, 1),
            fx(4, 1, 5, 1, 0),
        ];
        assert_eq!(streak(&fixtures, 1, StreakKind::Unbeaten), 4);
        assert_eq!(streak(&fixtures, 1, StreakKind::Winless), 0);
        assert_eq!(streak(&fixtures, 1, StreakKind::CleanSheet), 1);
    }

    #[test]
    fn winless_run_of_draws_and_losses() {
        let fixtures = vec![fx(1, 1, 2, 1, 0), fx(2, 2, 1, 1, 1), fx(3, 1, 3, 0, 2)];
        assert_eq!(streak(&fixtures, 1, StreakKind::Winless), 2);
        assert_eq!(streak(&fixtures, 1, StreakKind::Unbeaten), 0);
    }

    #[test]
    fn results_for_flips_score_and_venue_for_away_games() {
        let fixtures = vec![fx(1, 2, 1, 3, 1)];
        let view = latest_round(&fixtures, 1).unwrap();
        let out = results_for(&view, &[], 1);
        assert_eq!(out.len(), 1);
        assert_eq!(out[0].opponent, 2);
        assert_eq!(out[0].scored, 1);
        assert_eq!(out[0].conceded, 3);
        assert!(!out[0].home);
    }
}
