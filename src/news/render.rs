use super::model::*;

pub trait Ctx {
    fn club(&self, id: u32) -> String;
    fn player(&self, id: u32) -> String;
    fn comp(&self, id: u32) -> String;
    fn money(&self, v: i64) -> String {
        let a = v.unsigned_abs() as i64;
        if a >= 1_000_000 {
            let t = format!("€{:.1}m", a as f64 / 1_000_000.0);
            t.replace(".0m", "m")
        } else if a >= 1_000 {
            let t = format!("€{:.1}k", a as f64 / 1_000.0);
            t.replace(".0k", "k")
        } else {
            format!("€{}", a)
        }
    }
}

pub fn headline(story: &Story, cx: &dyn Ctx) -> String {
    let club = cx.club(story.club);
    let player = cx.player(story.player);
    let other = cx.club(story.other);
    let opp = if story.other != 0 {
        other.clone()
    } else {
        String::new()
    };
    match story.kind {
        Kind::MatchWon => {
            if story.other != 0 {
                format!("{} beat {} {}-{}", club, opp, story.a, story.b)
            } else {
                format!("{} win {}-{}", club, story.a, story.b)
            }
        }
        Kind::MatchDrew => {
            if story.other != 0 {
                format!("{} draw {}-{} with {}", club, story.a, story.b, opp)
            } else {
                format!("{} draw {}-{}", club, story.a, story.b)
            }
        }
        Kind::MatchLost => {
            if story.other != 0 {
                format!("{} fall {}-{} to {}", club, story.a, story.b, opp)
            } else {
                format!("{} lose {}-{}", club, story.a, story.b)
            }
        }
        Kind::Upset => {
            if story.other != 0 {
                format!("{} stun {} {}-{}", club, opp, story.a, story.b)
            } else {
                format!("{} spring an upset {}-{}", club, story.a, story.b)
            }
        }
        Kind::Rout => {
            if story.other != 0 {
                format!("{} rout {} {}-{}", club, opp, story.a, story.b)
            } else {
                format!("{} run riot {}-{}", club, story.a, story.b)
            }
        }
        Kind::HatTrick => {
            format!(
                "{} hat-trick for {} in {}-{} win",
                player, club, story.a, story.b
            )
        }
        Kind::UnbeatenRun => format!("{} extend unbeaten run to {} games", club, story.a),
        Kind::WinlessRun => format!("{} winless in {} matches", club, story.a),
        Kind::CleanSheetRun => format!("{} keep {} clean sheets in a row", club, story.a),
        Kind::LeagueTitle => format!("{} crowned champions", club),
        Kind::CupWin => format!("{} lift the cup", club),
        Kind::CupFinal => format!("{} reach the cup final", club),
        Kind::Promotion => format!("{} promoted", club),
        Kind::Relegation => format!("{} relegated", club),
        Kind::GoldenBoot => format!("{} wins the Golden Boot with {} goals", player, story.a),
        Kind::BallonDOr => format!("{} named the world's best player", player),
        Kind::SigningIn => format!("{} sign {} for {}", club, player, cx.money(story.money)),
        Kind::PlayerSold => format!("{} sell {} for {}", club, player, cx.money(story.money)),
        Kind::ContractRenewal => format!("{} extend {}'s contract", club, player),
        Kind::PlayerReleased => format!("{} release {}", club, player),
        Kind::LoanIn => format!("{} loan in {}", club, player),
        Kind::LoanOut => format!("{} loan out {}", club, player),
        Kind::LoanRecall => format!("{} recall {} from loan", club, player),
        Kind::BuyOptionExercised => format!(
            "{} make {}'s move permanent for {}",
            club,
            player,
            cx.money(story.money)
        ),
        Kind::WindowOpens => {
            if story.other != 0 {
                format!("Transfer window opens in {}", cx.comp(story.other))
            } else {
                "Transfer window opens".to_string()
            }
        }
        Kind::WindowShuts => {
            if story.other != 0 {
                format!("Transfer window shuts in {}", cx.comp(story.other))
            } else {
                "Transfer window shuts".to_string()
            }
        }
        Kind::DeadlineDay => "Deadline day".to_string(),
        Kind::RecordSigning => format!(
            "{} break transfer record for {} at {}",
            club,
            player,
            cx.money(story.money)
        ),
        Kind::Injury => format!(
            "{} injured, out {} week{}",
            player,
            story.a,
            if story.a == 1 { "" } else { "s" }
        ),
        Kind::InjuryReturn => format!("{} returns from injury", player),
        Kind::Suspension => format!(
            "{} suspended for {} game{}",
            player,
            story.a,
            if story.a == 1 { "" } else { "s" }
        ),
        Kind::RedCard => format!("{} sent off", player),
        Kind::TrainingGain => format!("{} gains from training", player),
        Kind::PositionRetrain => format!("{} retrains in a new role", player),
        Kind::ManagerSack => format!("{} sack the manager", club),
        Kind::ManagerAppointed => format!("{} appoint a new manager", club),
        Kind::BoardConfidenceUp => format!("Board confidence rises at {}", club),
        Kind::BoardConfidenceDown => format!("Board confidence falls at {}", club),
        Kind::BoardExpectation => format!("Board sets expectations at {}", club),
        Kind::StaffHired => format!("{} hire new backroom staff", club),
        Kind::StaffLeft => format!("{} lose backroom staff", club),
        Kind::FanMoodUp => format!("{} fans in good spirits", club),
        Kind::FanMoodDown => format!("{} fans grow restless", club),
        Kind::YouthIntake => format!("{} youth intake arrives", club),
        Kind::ScoutAssignment => format!("{} assign a new scout", club),
        Kind::ScoutReport => format!("Scout report on {}", player),
        Kind::FinanceMilestone => {
            if story.money != 0 {
                format!(
                    "{} reach a financial milestone of {}",
                    club,
                    cx.money(story.money)
                )
            } else {
                format!("{} reach a financial milestone", club)
            }
        }
    }
}

pub fn body(story: &Story, cx: &dyn Ctx) -> Option<String> {
    let club = cx.club(story.club);
    let player = cx.player(story.player);
    match story.kind {
        Kind::LeagueTitle => Some(format!(
            "{} have been crowned champions after a season of consistent performances. The title confirms their place at the top of the table.",
            club
        )),
        Kind::CupWin => Some(format!(
            "{} lift the trophy after a hard-fought cup run. The victory caps a memorable campaign for the club.",
            club
        )),
        Kind::CupFinal => Some(format!(
            "{} have booked their place in the cup final. One more win would deliver silverware.",
            club
        )),
        Kind::Promotion => Some(format!(
            "{} secure promotion after a strong season. The club will play at a higher level next year.",
            club
        )),
        Kind::Relegation => Some(format!(
            "{} are relegated after a difficult campaign. Rebuilding starts now.",
            club
        )),
        Kind::ManagerSack => Some(format!(
            "{} part company with their manager. The board cites recent results as the reason for the change.",
            club
        )),
        Kind::ManagerAppointed => Some(format!(
            "{} appoint a new manager to steady the ship. Expectations are set for the run-in.",
            club
        )),
        Kind::RecordSigning => Some(format!(
            "{} break their transfer record to land {}. The fee underlines the club's ambition.",
            club, player
        )),
        Kind::SigningIn => Some(format!(
            "{} complete the signing of {} for {}. The new arrival is expected to strengthen the squad.",
            club, player, cx.money(story.money)
        )),
        Kind::PlayerSold => Some(format!(
            "{} agree to sell {} for {}. The move frees up funds for reinvestment.",
            club, player, cx.money(story.money)
        )),
        Kind::BuyOptionExercised => Some(format!(
            "{} make {}'s loan move permanent for {}. The player has impressed since arriving.",
            club, player, cx.money(story.money)
        )),
        Kind::Injury => Some(format!(
            "{} faces a spell on the sidelines. The injury is a blow to the squad's plans.",
            player
        )),
        Kind::Suspension => Some(format!(
            "{} will miss upcoming fixtures through suspension. The absence will be felt in the side.",
            player
        )),
        Kind::RedCard => Some(format!(
            "{} was dismissed and will serve a ban. The sending-off changed the course of the match.",
            player
        )),
        Kind::GoldenBoot => Some(format!(
            "{} claims the Golden Boot with {} goals. A fine individual season is rewarded.",
            player, story.a
        )),
        Kind::BallonDOr => Some(format!(
            "{} is named the world's best player. The award crowns an outstanding year.",
            player
        )),
        Kind::Upset => Some(format!(
            "{} pull off a surprise result. Few saw this one coming.",
            club
        )),
        Kind::Rout => Some(format!(
            "{} dominate from start to finish. The scoreline reflects their superiority.",
            club
        )),
        Kind::HatTrick => Some(format!(
            "{} scores three to settle the contest. A match-winning display.",
            player
        )),
        Kind::BoardConfidenceDown => Some(format!(
            "The board's confidence in the manager dips at {}. Results must improve.",
            club
        )),
        _ => None,
    }
}
