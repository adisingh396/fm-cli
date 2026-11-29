//! Real-roster European entry selection, separate from match strength/scoring.
//! The reference season is sourced. Future access/qualifying is an explicitly
//! labelled model, not an implementation of UEFA's complete coefficient ledger.
use rand::Rng;
use std::collections::{BTreeMap, HashSet};

/// Club associations and source-player nationalities use different aliases.
/// Resolve identity only; do not infer an association from roster nationality.
pub fn association_name(name: &str) -> &str {
    match name {
        "Holland" => "Netherlands",
        "Czechia" => "Czech Republic",
        "Türkiye" => "Turkey",
        _ => name,
    }
}

#[derive(Clone)]
pub struct Candidate {
    pub team: usize,
    pub name: String,
    pub association: String,
    /// One-based finish (reputation order only where no table exists).
    pub place: usize,
    pub quality: f32,
    pub completed_table: bool,
}

pub struct Entry {
    pub team: usize,
    pub route: String,
    pub pot: usize,
    pub seed_basis: &'static str,
}

pub struct Field {
    pub entries: Vec<Entry>,
    pub missing_rated_squads: Vec<String>,
    pub reference_season: Option<&'static str>,
}

pub fn reference() -> &'static serde_json::Value {
    static DATA: std::sync::OnceLock<serde_json::Value> = std::sync::OnceLock::new();
    DATA.get_or_init(|| {
        serde_json::from_str(include_str!("../data/benchmarks/ucl-2026-27-field.json"))
            .expect("validated UCL reference field")
    })
}

// 2024+ access-list structure: 25 domestic direct berths. Association ranking
// is a fixed starting approximation; no club name appears in the policy.
const DIRECT: [(&str, usize); 10] = [
    ("England", 4),
    ("Italy", 4),
    ("Spain", 4),
    ("Germany", 4),
    ("France", 3),
    ("Netherlands", 2),
    ("Portugal", 1),
    ("Belgium", 1),
    ("Czech Republic", 1),
    ("Turkey", 1),
];

fn append(entries: &mut Vec<Entry>, seen: &mut HashSet<usize>, c: &Candidate, route: &str) {
    if seen.insert(c.team) {
        let evidence = if c.completed_table {
            "completed domestic table"
        } else {
            "source coverage/reputation estimate; no completed domestic table"
        };
        entries.push(Entry {
            team: c.team,
            route: format!("{route}; {evidence}"),
            pot: 0,
            seed_basis: "draw-compatible squad-quality seeding, not a UEFA coefficient",
        });
    }
}

fn qualifying_order<'a>(candidates: Vec<&'a Candidate>, rng: &mut impl Rng) -> Vec<&'a Candidate> {
    // Weighted sampling without replacement. No fabricated qualifying matches,
    // goals or trophies; quality affects an explicitly labelled entry estimate.
    let mut keyed: Vec<_> = candidates
        .into_iter()
        .map(|c| {
            let weight = ((c.quality - 65.0) / 7.0).clamp(-6.0, 6.0).exp();
            (rng.gen::<f32>().max(0.000001).ln() / weight, c)
        })
        .collect();
    keyed.sort_by(|a, b| b.0.total_cmp(&a.0).then(a.1.team.cmp(&b.1.team)));
    keyed.into_iter().map(|(_, c)| c).collect()
}

pub fn select(
    candidates: &[Candidate],
    reference_season: bool,
    holders: &[usize],
    performance_spots: &[String],
    rng: &mut impl Rng,
) -> Option<Field> {
    let mut by_association: BTreeMap<&str, Vec<&Candidate>> = BTreeMap::new();
    for c in candidates {
        by_association
            .entry(association_name(&c.association))
            .or_default()
            .push(c);
    }
    for group in by_association.values_mut() {
        group.sort_by(|a, b| {
            a.place
                .cmp(&b.place)
                .then(b.quality.total_cmp(&a.quality))
                .then(a.team.cmp(&b.team))
        });
    }
    let mut entries = Vec::new();
    let mut seen = HashSet::new();
    if reference_season {
        let mut missing = Vec::new();
        let mut missing_pots = Vec::new();
        for club in reference()["clubs"].as_array()? {
            let name = club["database_name"].as_str()?;
            let pot = club["source_pot"].as_u64()? as usize;
            if let Some(c) = candidates.iter().find(|c| c.name == name) {
                seen.insert(c.team);
                entries.push(Entry { team: c.team, route: "Verified FotMob 2026/27 league-phase entrant; real-identity squad (attribute provenance disclosed separately)".into(),
                    pot, seed_basis: "UEFA 27 August 2026 published pot" });
            } else {
                missing.push(club["name"].as_str()?.to_owned());
                missing_pots.push(pot);
            }
        }
        // Do not turn missing real player profiles into generated celebrities.
        // Provisional coverage replacements are genuine, rated clubs and are
        // visibly NOT described as the actual missing entrants.
        let mut replacements: Vec<_> = candidates
            .iter()
            .filter(|c| !seen.contains(&c.team) && c.place == 1)
            .collect();
        replacements.sort_by(|a, b| b.quality.total_cmp(&a.quality).then(a.team.cmp(&b.team)));
        for ((missing_name, pot), c) in missing.iter().zip(missing_pots).zip(replacements) {
            seen.insert(c.team);
            entries.push(Entry { team: c.team, route: format!("Provisional real-roster replacement for {missing_name}: rated squad unavailable; NOT the actual 2026/27 entrant"),
                pot, seed_basis: "provisional replacement slot, not an official club coefficient" });
        }
        if entries.len() != 36 {
            return None;
        }
        entries.sort_by_key(|entry| (entry.pot, entry.team));
        return Some(Field {
            entries,
            missing_rated_squads: missing,
            reference_season: Some("2026/2027"),
        });
    }

    for (association, places) in DIRECT {
        for c in by_association
            .get(association)
            .into_iter()
            .flatten()
            .take(places)
        {
            append(
                &mut entries,
                &mut seen,
                c,
                "Domestic direct entry (starting association access model)",
            );
        }
    }
    // Additional places are next finishers, never all clubs from a reserve pool.
    for association in performance_spots.iter().take(2) {
        if let Some(c) = by_association
            .get(association_name(association))
            .into_iter()
            .flatten()
            .find(|c| !seen.contains(&c.team))
        {
            append(
                &mut entries,
                &mut seen,
                c,
                "European performance place (UCL-only simulation estimate)",
            );
        }
    }
    let mut holder_places = 0;
    for &team in holders.iter().take(2) {
        if let Some(c) = candidates
            .iter()
            .find(|c| c.team == team && !seen.contains(&team))
        {
            append(
                &mut entries,
                &mut seen,
                c,
                "Defending European title holder",
            );
            holder_places += 1;
        }
    }
    let mut champions: Vec<_> = by_association
        .values()
        .filter_map(|g| g.first().copied())
        .filter(|c| !seen.contains(&c.team))
        .collect();
    champions.sort_by(|a, b| b.quality.total_cmp(&a.quality).then(a.team.cmp(&b.team)));
    for c in champions.iter().take(2 - holder_places) {
        append(
            &mut entries,
            &mut seen,
            c,
            "Rebalanced title-holder place (quality proxy, not UEFA club coefficient)",
        );
    }
    let champions = champions
        .into_iter()
        .filter(|c| !seen.contains(&c.team))
        .collect();
    for c in qualifying_order(champions, rng).into_iter().take(5) {
        append(
            &mut entries,
            &mut seen,
            c,
            "Champions-path qualifying probability estimate; qualifying matches not simulated",
        );
    }
    let league_path = candidates
        .iter()
        .filter(|c| {
            c.place > 1
                && c.place <= 4
                && !seen.contains(&c.team)
                && (DIRECT
                    .iter()
                    .skip(4)
                    .any(|(a, _)| *a == association_name(&c.association))
                    || ["Austria", "Scotland", "Norway", "Greece", "Switzerland"]
                        .contains(&association_name(&c.association)))
        })
        .collect();
    for c in qualifying_order(league_path, rng).into_iter().take(2) {
        append(
            &mut entries,
            &mut seen,
            c,
            "League-path qualifying probability estimate; qualifying matches not simulated",
        );
    }
    if entries.len() != 36 {
        return None;
    }
    entries.sort_by(|a, b| {
        let ca = candidates.iter().find(|c| c.team == a.team).unwrap();
        let cb = candidates.iter().find(|c| c.team == b.team).unwrap();
        let champion_a = holders.first() == Some(&a.team);
        let champion_b = holders.first() == Some(&b.team);
        champion_b
            .cmp(&champion_a)
            .then(cb.quality.total_cmp(&ca.quality))
            .then(a.team.cmp(&b.team))
    });
    let mut totals = BTreeMap::<&str, usize>::new();
    for entry in &entries {
        let c = candidates.iter().find(|c| c.team == entry.team)?;
        *totals.entry(association_name(&c.association)).or_default() += 1;
    }
    let limit = |association: &str| {
        crate::european_draw::association_pot_limit(totals.get(association).copied().unwrap_or(0))
    };
    // Respect both same-pot and cross-pot opponent capacity. A six-club
    // association can occupy at most three slots per pot, not four, because
    // all six need two opponents from that pot and each other club may face
    // only two of them. Move the lowest seed without changing an entrant,
    // rating, entitlement, or any official reference-season pot.
    for pot in 0..4 {
        let start = pot * 9;
        let end = start + 9;
        loop {
            let mut counts = BTreeMap::<&str, usize>::new();
            for entry in &entries[start..end] {
                let c = candidates.iter().find(|c| c.team == entry.team)?;
                *counts.entry(association_name(&c.association)).or_default() += 1;
            }
            let Some((&over, _)) = counts
                .iter()
                .find(|(association, count)| **count > limit(association))
            else {
                break;
            };
            let from = (start..end).rev().find(|&i| {
                candidates
                    .iter()
                    .any(|c| c.team == entries[i].team && association_name(&c.association) == over)
            })?;
            let to = (end..entries.len()).find(|&i| {
                candidates.iter().any(|c| {
                    c.team == entries[i].team
                        && association_name(&c.association) != over
                        && counts
                            .get(association_name(&c.association))
                            .copied()
                            .unwrap_or(0)
                            < limit(association_name(&c.association))
                })
            })?;
            entries.swap(from, to);
        }
    }
    for (i, entry) in entries.iter_mut().enumerate() {
        entry.pot = i / 9 + 1;
    }
    Some(Field {
        entries,
        missing_rated_squads: Vec::new(),
        reference_season: None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use rand_pcg::Pcg64Mcg;

    fn candidates() -> Vec<Candidate> {
        [
            "England",
            "Italy",
            "Spain",
            "Germany",
            "France",
            "Holland",
            "Portugal",
            "Belgium",
            "Czech Republic",
            "Turkey",
            "Austria",
            "Scotland",
            "Norway",
            "Greece",
            "Switzerland",
            "Sweden",
            "Poland",
            "Romania",
            "Croatia",
            "Ukraine",
        ]
        .iter()
        .enumerate()
        .flat_map(|(a, association)| {
            (1..=18).map(move |place| {
                let team = a * 18 + place - 1;
                Candidate {
                    team,
                    name: format!("Fixture club {team}"),
                    association: (*association).into(),
                    place,
                    quality: 99.0 - a as f32 * 0.4 - place as f32 * 0.1,
                    completed_table: true,
                }
            })
        })
        .collect()
    }

    #[test]
    fn domestic_entry_includes_dutch_alias_and_rejects_low_finishers() {
        let candidates = candidates();
        for seed in 1..=32 {
            let field = select(
                &candidates,
                false,
                &[],
                &["England".into(), "Spain".into()],
                &mut Pcg64Mcg::new(seed),
            )
            .expect("covered access model");
            assert_eq!(field.entries.len(), 36);
            assert_eq!(
                field
                    .entries
                    .iter()
                    .map(|e| e.team)
                    .collect::<HashSet<_>>()
                    .len(),
                36
            );
            for (association, places) in DIRECT {
                for c in candidates.iter().filter(|c| {
                    association_name(&c.association) == association && c.place <= places
                }) {
                    assert!(field.entries.iter().any(|entry| entry.team == c.team));
                }
            }
            assert!(field
                .entries
                .iter()
                .all(|entry| candidates[entry.team].place <= 5));
            let associations: Vec<_> = field
                .entries
                .iter()
                .map(|e| association_name(&candidates[e.team].association))
                .collect();
            assert!(
                crate::european_draw::league_phase(&associations, &mut Pcg64Mcg::new(seed))
                    .is_some(),
                "qualified field undrawable: seed {seed}"
            );
        }
    }

    #[test]
    fn six_entrants_do_not_overload_another_associations_pot_capacity() {
        let candidates = candidates();
        let field = select(
            &candidates,
            false,
            &[17],
            &["England".into(), "Spain".into()],
            &mut Pcg64Mcg::new(1),
        )
        .unwrap();
        let english = |entry: &Entry| candidates[entry.team].association == "England";
        assert_eq!(field.entries.iter().filter(|e| english(e)).count(), 6);
        for pot in field.entries.chunks_exact(9) {
            assert!(pot.iter().filter(|e| english(e)).count() <= 3,
                "six entrants need twelve opponents in each pot; five other clubs can supply only ten");
        }
    }

    #[test]
    fn out_of_places_holder_qualifies_without_freezing_next_years_field() {
        let mut candidates = candidates();
        let holder = 17;
        let first = select(
            &candidates,
            false,
            &[holder],
            &["France".into(), "Italy".into()],
            &mut Pcg64Mcg::new(17),
        )
        .unwrap();
        assert!(first
            .entries
            .iter()
            .any(|e| e.team == holder && e.route.contains("holder")));
        assert_eq!(first.entries[0].team, holder);
        for c in candidates.iter_mut().filter(|c| c.association == "England") {
            c.place = 19 - c.place;
        }
        let next = select(
            &candidates,
            false,
            &[],
            &["France".into(), "Italy".into()],
            &mut Pcg64Mcg::new(17),
        )
        .unwrap();
        assert!(!next.entries.iter().any(|e| e.team == 0));
        assert!(next.entries.iter().any(|e| e.team == 17));
    }

    #[test]
    fn entry_sampling_repeats_for_the_same_seed() {
        let candidates = candidates();
        let run = || {
            select(
                &candidates,
                false,
                &[],
                &["England".into(), "Spain".into()],
                &mut Pcg64Mcg::new(91),
            )
            .unwrap()
            .entries
            .into_iter()
            .map(|e| e.team)
            .collect::<Vec<_>>()
        };
        assert_eq!(run(), run());
    }
}
