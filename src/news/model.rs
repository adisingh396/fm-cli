use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq, Copy)]
pub enum Kind {
    // Pitch
    MatchWon,
    MatchDrew,
    MatchLost,
    Upset,
    Rout,
    HatTrick,
    UnbeatenRun,
    WinlessRun,
    CleanSheetRun,
    LeagueTitle,
    CupWin,
    CupFinal,
    Promotion,
    Relegation,
    GoldenBoot,
    BallonDOr,
    // Market
    SigningIn,
    PlayerSold,
    ContractRenewal,
    PlayerReleased,
    LoanIn,
    LoanOut,
    LoanRecall,
    BuyOptionExercised,
    WindowOpens,
    WindowShuts,
    DeadlineDay,
    RecordSigning,
    // Squad
    Injury,
    InjuryReturn,
    Suspension,
    RedCard,
    TrainingGain,
    PositionRetrain,
    // Dugout
    ManagerSack,
    ManagerAppointed,
    BoardConfidenceUp,
    BoardConfidenceDown,
    BoardExpectation,
    StaffHired,
    StaffLeft,
    // Fans
    FanMoodUp,
    FanMoodDown,
    // Academy
    YouthIntake,
    ScoutAssignment,
    ScoutReport,
    // Ledger
    FinanceMilestone,
}

impl Kind {
    pub fn base_priority(&self) -> u16 {
        match self {
            Kind::LeagueTitle | Kind::Relegation | Kind::Promotion | Kind::CupWin => 100,
            Kind::CupFinal => 95,
            Kind::ManagerSack | Kind::ManagerAppointed => 92,
            Kind::RecordSigning => 88,
            Kind::BallonDOr | Kind::GoldenBoot => 86,
            Kind::SigningIn | Kind::PlayerSold => 76,
            Kind::Injury | Kind::Suspension | Kind::RedCard => 70,
            Kind::Upset | Kind::Rout | Kind::HatTrick => 66,
            Kind::MatchWon | Kind::MatchDrew | Kind::MatchLost => 60,
            Kind::UnbeatenRun | Kind::WinlessRun | Kind::CleanSheetRun => 58,
            Kind::BoardConfidenceUp
            | Kind::BoardConfidenceDown
            | Kind::BoardExpectation
            | Kind::StaffHired
            | Kind::StaffLeft => 54,
            Kind::ContractRenewal
            | Kind::PlayerReleased
            | Kind::LoanIn
            | Kind::LoanOut
            | Kind::LoanRecall
            | Kind::BuyOptionExercised
            | Kind::WindowOpens
            | Kind::WindowShuts
            | Kind::DeadlineDay => 50,
            Kind::YouthIntake
            | Kind::ScoutAssignment
            | Kind::ScoutReport
            | Kind::FanMoodUp
            | Kind::FanMoodDown
            | Kind::FinanceMilestone => 40,
            Kind::TrainingGain | Kind::PositionRetrain | Kind::InjuryReturn => 36,
        }
    }
    pub fn recurring(&self) -> bool {
        matches!(
            self,
            Kind::MatchWon
                | Kind::MatchDrew
                | Kind::MatchLost
                | Kind::BoardConfidenceUp
                | Kind::BoardConfidenceDown
                | Kind::FanMoodUp
                | Kind::FanMoodDown
                | Kind::FinanceMilestone
        )
    }
    pub fn quotes_fee(&self) -> bool {
        matches!(
            self,
            Kind::SigningIn
                | Kind::PlayerSold
                | Kind::RecordSigning
                | Kind::ContractRenewal
                | Kind::BuyOptionExercised
        )
    }
    pub fn quotes_rating(&self) -> bool {
        matches!(
            self,
            Kind::BallonDOr
                | Kind::GoldenBoot
                | Kind::MatchWon
                | Kind::MatchDrew
                | Kind::MatchLost
                | Kind::CupFinal
        )
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq, Copy)]
pub enum Desk {
    Pitch,
    Market,
    Squad,
    Dugout,
    Fans,
    Academy,
    Ledger,
}

impl Desk {
    pub fn label(&self) -> &'static str {
        match self {
            Desk::Pitch => "ON THE PITCH",
            Desk::Market => "TRANSFER MARKET",
            Desk::Squad => "SQUAD & MEDICAL",
            Desk::Dugout => "THE DUGOUT",
            Desk::Fans => "FROM THE TERRACES",
            Desk::Academy => "ACADEMY & SCOUTING",
            Desk::Ledger => "THE LEDGER",
        }
    }
    pub fn of(kind: Kind) -> Desk {
        match kind {
            Kind::MatchWon
            | Kind::MatchDrew
            | Kind::MatchLost
            | Kind::Upset
            | Kind::Rout
            | Kind::HatTrick
            | Kind::UnbeatenRun
            | Kind::WinlessRun
            | Kind::CleanSheetRun
            | Kind::LeagueTitle
            | Kind::CupWin
            | Kind::CupFinal
            | Kind::Promotion
            | Kind::Relegation
            | Kind::GoldenBoot
            | Kind::BallonDOr => Desk::Pitch,
            Kind::SigningIn
            | Kind::PlayerSold
            | Kind::ContractRenewal
            | Kind::PlayerReleased
            | Kind::LoanIn
            | Kind::LoanOut
            | Kind::LoanRecall
            | Kind::BuyOptionExercised
            | Kind::WindowOpens
            | Kind::WindowShuts
            | Kind::DeadlineDay
            | Kind::RecordSigning => Desk::Market,
            Kind::Injury
            | Kind::InjuryReturn
            | Kind::Suspension
            | Kind::RedCard
            | Kind::TrainingGain
            | Kind::PositionRetrain => Desk::Squad,
            Kind::ManagerSack
            | Kind::ManagerAppointed
            | Kind::BoardConfidenceUp
            | Kind::BoardConfidenceDown
            | Kind::BoardExpectation
            | Kind::StaffHired
            | Kind::StaffLeft => Desk::Dugout,
            Kind::FanMoodUp | Kind::FanMoodDown => Desk::Fans,
            Kind::YouthIntake | Kind::ScoutAssignment | Kind::ScoutReport => Desk::Academy,
            Kind::FinanceMilestone => Desk::Ledger,
        }
    }
}

fn default_kind() -> Kind {
    Kind::MatchDrew
}

fn default_priority() -> u16 {
    Kind::MatchDrew.base_priority()
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq, Copy, Default)]
pub enum Mood {
    #[default]
    Triumph,
    Upbeat,
    Steady,
    Uneasy,
    Crisis,
}

impl Mood {
    pub fn label(&self) -> &'static str {
        match self {
            Mood::Triumph => "IN TRIUMPH",
            Mood::Upbeat => "UPBEAT",
            Mood::Steady => "HOLDING STEADY",
            Mood::Uneasy => "UNEASY",
            Mood::Crisis => "IN CRISIS",
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Story {
    #[serde(default = "default_kind")]
    pub kind: Kind,
    #[serde(default = "default_priority")]
    pub priority: u16,
    #[serde(default)]
    pub season: u16,
    #[serde(default)]
    pub week: u8,
    #[serde(default)]
    pub club: u32,
    #[serde(default)]
    pub player: u32,
    #[serde(default)]
    pub other: u32,
    #[serde(default)]
    pub a: i32,
    #[serde(default)]
    pub b: i32,
    #[serde(default)]
    pub money: i64,
    #[serde(default)]
    pub home: bool,
}

impl Default for Story {
    fn default() -> Self {
        let kind = default_kind();
        Self {
            kind,
            priority: kind.base_priority(),
            season: 0,
            week: 0,
            club: 0,
            player: 0,
            other: 0,
            a: 0,
            b: 0,
            money: 0,
            home: false,
        }
    }
}

impl Story {
    pub fn new(kind: Kind) -> Self {
        Self {
            kind,
            priority: kind.base_priority(),
            season: 0,
            week: 0,
            club: 0,
            player: 0,
            other: 0,
            a: 0,
            b: 0,
            money: 0,
            home: false,
        }
    }
    pub fn at(mut self, club: u32) -> Self {
        self.club = club;
        self
    }
    pub fn about(mut self, player: u32) -> Self {
        self.player = player;
        self
    }
    pub fn against(mut self, other: u32) -> Self {
        self.other = other;
        self
    }
    pub fn with(mut self, a: i32, b: i32) -> Self {
        self.a = a;
        self.b = b;
        self
    }
    pub fn fee(mut self, money: i64) -> Self {
        self.money = money;
        self
    }
    pub fn at_home(mut self, home: bool) -> Self {
        self.home = home;
        self
    }
    pub fn in_season(mut self, season: u16, week: u8) -> Self {
        self.season = season;
        self.week = week;
        self
    }
    pub fn priority(mut self, p: u16) -> Self {
        self.priority = p;
        self
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct IssueResult {
    #[serde(default)]
    pub opponent: u32,
    #[serde(default)]
    pub scored: u8,
    #[serde(default)]
    pub conceded: u8,
    #[serde(default)]
    pub home: bool,
}

impl Default for IssueResult {
    fn default() -> Self {
        Self {
            opponent: 0,
            scored: 0,
            conceded: 0,
            home: false,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
pub struct Issue {
    #[serde(default)]
    pub number: u32,
    #[serde(default)]
    pub season: u16,
    #[serde(default)]
    pub week: u8,
    #[serde(default)]
    pub mood: Mood,
    #[serde(default)]
    pub stories: Vec<Story>,
    #[serde(default)]
    pub results: Vec<IssueResult>,
}

impl Issue {
    pub fn lead(&self) -> Option<&Story> {
        self.stories.first()
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Newsroom {
    #[serde(default)]
    pub masthead: u8,
    #[serde(default)]
    pub issues: Vec<Issue>,
    #[serde(default)]
    pub pending: Vec<Story>,
    #[serde(default)]
    pub last_season: u16,
    #[serde(default)]
    pub last_week: u8,
    #[serde(default)]
    pub published_any: bool,
    #[serde(default)]
    pub last_round: u16,
    #[serde(default)]
    pub last_board: u8,
    #[serde(default)]
    pub last_fan: u8,
}

impl Default for Newsroom {
    fn default() -> Self {
        Self {
            masthead: 0,
            issues: Vec::new(),
            pending: Vec::new(),
            last_season: 0,
            last_week: 0,
            published_any: false,
            last_round: 0,
            last_board: 60,
            last_fan: 60,
        }
    }
}

impl Newsroom {
    pub const MAX_ISSUES: usize = 100;
    pub const MAX_PENDING: usize = 400;

    pub fn new(club: u32) -> Self {
        Self {
            masthead: Self::masthead_for(club),
            issues: Vec::new(),
            pending: Vec::new(),
            last_season: 0,
            last_week: 0,
            published_any: false,
            last_round: 0,
            last_board: 60,
            last_fan: 60,
        }
    }
    pub fn masthead_for(club: u32) -> u8 {
        ((club as u64 * 2654435761) % 6) as u8
    }
    pub fn name(&self) -> &'static str {
        MASTHEADS[self.masthead as usize % 6]
    }
    pub fn note(&mut self, story: Story) {
        self.pending.push(story);
        while self.pending.len() > Self::MAX_PENDING {
            self.pending.remove(0);
        }
    }
    pub fn publish(&mut self, issue: Issue) {
        self.issues.insert(0, issue);
        if self.issues.len() > Self::MAX_ISSUES {
            self.issues.truncate(Self::MAX_ISSUES);
        }
    }
    pub fn latest(&self) -> Option<&Issue> {
        self.issues.first()
    }
    pub fn is_published_for(&self, season: u16, round: u16) -> bool {
        self.published_any && self.last_season == season && self.last_round == round
    }
    pub fn mark_published(&mut self, season: u16, round: u16) {
        self.last_season = season;
        self.last_round = round;
        self.published_any = true;
    }
}

pub const MASTHEADS: [&str; 6] = [
    "The Terrace",
    "Matchday Herald",
    "The Touchline",
    "Club & Country",
    "The Final Whistle",
    "Saturday Post",
];
