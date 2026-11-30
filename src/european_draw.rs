//! Association-protected league-phase fixtures. No club identities or results
//! enter the draw. Qualification and seeding are the caller's responsibility.
use rand::{seq::SliceRandom, Rng};

#[cfg(test)]
struct Draw {
    association: Vec<usize>,
    counts: Vec<Vec<u8>>,
    met: Vec<Vec<bool>>,
    home_pots: Vec<[bool; 4]>,
    away_pots: Vec<[bool; 4]>,
    rounds: usize,
    nodes: usize,
}

#[cfg(test)]
impl Draw {
    fn legal(&self, a: usize, b: usize) -> bool {
        a != b
            && self.association[a] != self.association[b]
            && !self.met[a][b]
            && self.counts[a][self.association[b]] < 2
            && self.counts[b][self.association[a]] < 2
            && (self.can_host(a, b) || self.can_host(b, a))
    }

    fn can_host(&self, home: usize, away: usize) -> bool {
        !self.home_pots[home][away / 9] && !self.away_pots[away][home / 9]
    }

    fn set_pair(&mut self, a: usize, b: usize, add: bool) {
        self.met[a][b] = add;
        self.met[b][a] = add;
        self.home_pots[a][b / 9] = add;
        self.away_pots[b][a / 9] = add;
        if add {
            self.counts[a][self.association[b]] += 1;
            self.counts[b][self.association[a]] += 1;
        } else {
            self.counts[a][self.association[b]] -= 1;
            self.counts[b][self.association[a]] -= 1;
        }
    }

    fn feasible(&self, round: usize, paired: &[bool]) -> bool {
        (0..self.association.len()).all(|a| {
            let needed = self.rounds - round - usize::from(paired[a]);
            for pot in 0..4 {
                let need_home = !self.home_pots[a][pot];
                let need_away = !self.away_pots[a][pot];
                let available: Vec<_> = (pot * 9..pot * 9 + 9)
                    .filter(|&b| self.legal(a, b))
                    .collect();
                if available.len() < usize::from(need_home) + usize::from(need_away)
                    || (need_home && !available.iter().any(|&b| self.can_host(a, b)))
                    || (need_away && !available.iter().any(|&b| self.can_host(b, a)))
                {
                    return false;
                }
            }
            let mut available = vec![0usize; self.counts[a].len()];
            for b in 0..self.association.len() {
                if self.legal(a, b) {
                    available[self.association[b]] += 1;
                }
            }
            available
                .iter()
                .enumerate()
                .map(|(assoc, &n)| n.min((2 - self.counts[a][assoc]) as usize))
                .sum::<usize>()
                >= needed
        })
    }

    fn matching(
        &mut self,
        round: usize,
        paired: &mut [bool],
        pairs: &mut Vec<(usize, usize)>,
        rng: &mut impl Rng,
    ) -> bool {
        if self.nodes == 0 {
            return false;
        }
        self.nodes -= 1;
        if paired.iter().all(|p| *p) {
            return true;
        }
        let mut best: Option<(usize, Vec<(usize, bool)>)> = None;
        for a in 0..paired.len() {
            if paired[a] {
                continue;
            }
            let mut candidates = Vec::new();
            for b in 0..paired.len() {
                if paired[b] || !self.legal(a, b) {
                    continue;
                }
                if self.can_host(a, b) {
                    candidates.push((b, true));
                }
                if self.can_host(b, a) {
                    candidates.push((b, false));
                }
            }
            if candidates.is_empty() {
                return false;
            }
            if best
                .as_ref()
                .map_or(true, |(_, current)| candidates.len() < current.len())
            {
                best = Some((a, candidates));
            }
        }
        let Some((a, mut candidates)) = best else {
            return false;
        };
        candidates.shuffle(rng);
        for (b, home) in candidates {
            let (h, v) = if home { (a, b) } else { (b, a) };
            self.set_pair(h, v, true);
            paired[a] = true;
            paired[b] = true;
            pairs.push((h, v));
            if self.feasible(round, paired) && self.matching(round, paired, pairs, rng) {
                return true;
            }
            pairs.pop();
            paired[a] = false;
            paired[b] = false;
            self.set_pair(h, v, false);
        }
        false
    }
}

/// Eight distinct opponents, none from the same association, at most two from
/// another association, one fixture per matchday and exactly four home/four
/// away, with two opponents per pot (one home/one away). The caller supplies
/// four contiguous pots of nine; this module does not invent club coefficients.
/// Bounded retries fail closed: never fall back to an illegal draw.
#[cfg(test)]
fn generate_template(rng: &mut impl Rng) -> Option<Vec<Vec<(usize, usize)>>> {
    let n = 36;
    // Separate the fixture/venue constraints from club-association assignment.
    // Solving both together makes a late pot conflict repeatedly undo an
    // entire matchday and can stall a season rollover.
    let association: Vec<_> = (0..n).map(|i| (i * 5 + i / 9) % 11).collect();
    for _ in 0..64 {
        let mut draw = Draw {
            association: association.clone(),
            counts: vec![vec![0; n]; n],
            met: vec![vec![false; n]; n],
            home_pots: vec![[false; 4]; n],
            away_pots: vec![[false; 4]; n],
            rounds: 8,
            nodes: 60_000,
        };
        if !draw.feasible(0, &vec![false; n]) {
            return None;
        }
        let mut rounds = Vec::new();
        for round in 0..8 {
            let mut pairs = Vec::new();
            if !draw.matching(round, &mut vec![false; n], &mut pairs, rng) {
                break;
            }
            rounds.push(pairs);
        }
        if rounds.len() != 8 {
            continue;
        }
        return Some(rounds);
    }
    None
}

/// An identity-free, generated eight-round fixture topology. Club assignment
/// and round ordering are seeded below. Retaining a validated topology avoids
/// solving the same pot/venue edge-colouring problem at every season rollover.
/// This is a legal-draw sampler, not UEFA's exact draw distribution/procedure.
fn seeded_template(rng: &mut impl Rng) -> Vec<Vec<(usize, usize)>> {
    let mut rounds = vec![
        vec![
            (0, 23),
            (3, 33),
            (26, 4),
            (7, 18),
            (1, 19),
            (5, 2),
            (9, 6),
            (24, 12),
            (8, 29),
            (14, 13),
            (21, 15),
            (20, 16),
            (30, 17),
            (11, 22),
            (25, 32),
            (10, 35),
            (34, 27),
            (28, 31),
        ],
        vec![
            (17, 9),
            (34, 10),
            (3, 26),
            (16, 25),
            (2, 12),
            (29, 11),
            (1, 15),
            (21, 0),
            (4, 14),
            (7, 6),
            (27, 8),
            (32, 13),
            (35, 5),
            (31, 24),
            (23, 33),
            (28, 22),
            (18, 30),
            (19, 20),
        ],
        vec![
            (32, 6),
            (35, 25),
            (22, 3),
            (28, 2),
            (20, 29),
            (33, 21),
            (7, 30),
            (4, 27),
            (0, 1),
            (26, 31),
            (5, 34),
            (16, 17),
            (8, 11),
            (13, 12),
            (15, 23),
            (24, 19),
            (9, 14),
            (10, 18),
        ],
        vec![
            (6, 10),
            (15, 0),
            (3, 4),
            (25, 11),
            (8, 21),
            (22, 18),
            (14, 2),
            (5, 9),
            (24, 28),
            (13, 19),
            (32, 20),
            (23, 7),
            (30, 26),
            (17, 34),
            (27, 33),
            (35, 16),
            (12, 29),
            (1, 31),
        ],
        vec![
            (6, 0),
            (19, 35),
            (25, 2),
            (20, 23),
            (22, 34),
            (21, 27),
            (18, 8),
            (13, 1),
            (11, 3),
            (17, 24),
            (4, 5),
            (15, 10),
            (26, 9),
            (33, 12),
            (16, 7),
            (30, 28),
            (14, 31),
            (29, 32),
        ],
        vec![
            (0, 35),
            (31, 4),
            (10, 11),
            (15, 32),
            (16, 28),
            (33, 30),
            (9, 27),
            (12, 21),
            (24, 5),
            (6, 20),
            (19, 14),
            (34, 1),
            (2, 7),
            (17, 8),
            (3, 13),
            (18, 25),
            (29, 23),
            (26, 22),
        ],
        vec![
            (19, 6),
            (8, 3),
            (20, 1),
            (11, 30),
            (28, 9),
            (14, 26),
            (0, 16),
            (23, 21),
            (13, 33),
            (7, 17),
            (35, 29),
            (27, 18),
            (12, 15),
            (31, 34),
            (2, 32),
            (25, 24),
            (10, 5),
            (4, 22),
        ],
        vec![
            (1, 8),
            (2, 24),
            (12, 4),
            (5, 25),
            (6, 28),
            (9, 20),
            (22, 10),
            (11, 16),
            (27, 14),
            (31, 15),
            (34, 19),
            (21, 26),
            (30, 3),
            (32, 35),
            (33, 0),
            (29, 7),
            (18, 13),
            (23, 17),
        ],
    ];
    rounds.shuffle(rng);
    if rng.gen::<bool>() {
        for pair in rounds.iter_mut().flatten() {
            *pair = (pair.1, pair.0);
        }
    }
    rounds
}

fn vary_template(rounds: &mut [Vec<(usize, usize)>], rng: &mut impl Rng) {
    let mut met = [[false; 36]; 36];
    for &(h, a) in rounds.iter().flatten() {
        met[h][a] = true;
        met[a][h] = true;
    }
    for _ in 0..2_000 {
        let round = &mut rounds[rng.gen_range(0..8)];
        let i = rng.gen_range(0..18);
        let j = rng.gen_range(0..18);
        let (h, a) = round[i];
        let (g, b) = round[j];
        if i == j || h / 9 != g / 9 || a / 9 != b / 9 || h == b || g == a || met[h][b] || met[g][a]
        {
            continue;
        }
        met[h][a] = false;
        met[a][h] = false;
        met[g][b] = false;
        met[b][g] = false;
        met[h][b] = true;
        met[b][h] = true;
        met[g][a] = true;
        met[a][g] = true;
        round[i] = (h, b);
        round[j] = (g, a);
    }
}

fn association_cost(
    assignment: &[usize],
    adjacent: &[Vec<usize>],
    association: &[usize],
) -> (u32, [u16; 36]) {
    let mut faults = [0u16; 36];
    for slot in 0..36 {
        let mut counts = [0u8; 36];
        for &opponent in &adjacent[slot] {
            let other = association[assignment[opponent]];
            counts[other] += 1;
            if other == association[assignment[slot]] {
                faults[slot] += 12;
            }
        }
        for count in counts {
            let excess = count.saturating_sub(2) as u16;
            faults[slot] += excess * excess * 2;
        }
    }
    (faults.iter().map(|&n| n as u32).sum(), faults)
}

/// Necessary pot capacity under the two-opponents-per-association rule.
/// If an association has M entrants and K in a pot, its clubs require 2M
/// opponents there, supplied by only 9-K other clubs, each at most twice.
/// Therefore M+K <= 9; the internal two-regular graph also requires K <= 4.
pub fn association_pot_limit(entrants: usize) -> usize {
    4.min(9usize.saturating_sub(entrants))
}

pub fn league_phase(associations: &[&str], rng: &mut impl Rng) -> Option<Vec<Vec<(usize, usize)>>> {
    if associations.len() != 36 || associations.iter().any(|a| a.is_empty()) {
        return None;
    }
    let mut names = Vec::new();
    let association: Vec<_> = associations
        .iter()
        .map(|a| {
            if let Some(i) = names.iter().position(|b| b == a) {
                i
            } else {
                names.push(*a);
                names.len() - 1
            }
        })
        .collect();
    let mut total = [0usize; 36];
    for &a in &association {
        total[a] += 1;
    }
    // Check both internal-pot and cross-pot association capacities before
    // sampling. Six entrants with four in one pot are already impossible.
    for pot in 0..4 {
        let mut counts = [0u8; 36];
        for &a in &association[pot * 9..pot * 9 + 9] {
            counts[a] += 1;
        }
        if counts
            .iter()
            .enumerate()
            .any(|(a, &n)| n as usize > association_pot_limit(total[a]))
        {
            return None;
        }
    }
    for _ in 0..48 {
        let mut template = seeded_template(rng);
        // Degree-preserving switches vary the graph as well as club slots.
        // Otherwise one retained topology can reject an otherwise feasible
        // association distribution. Every switch stays in one round and one
        // directed pot pairing, preserving all pot/venue/day constraints.
        vary_template(&mut template, rng);
        let mut adjacent = vec![Vec::new(); 36];
        for &(h, a) in template.iter().flatten() {
            adjacent[h].push(a);
            adjacent[a].push(h);
        }
        let mut switches = Vec::new();
        for (r, round) in template.iter().enumerate() {
            for i in 0..18 {
                for j in i + 1..18 {
                    if round[i].0 / 9 == round[j].0 / 9 && round[i].1 / 9 == round[j].1 / 9 {
                        switches.push((r, i, j));
                    }
                }
            }
        }
        let mut assignment: Vec<_> = (0..36).collect();
        for pot in 0..4 {
            assignment[pot * 9..pot * 9 + 9].shuffle(rng);
        }
        let (mut cost, mut faults) = association_cost(&assignment, &adjacent, &association);
        // Bounded constraint search only changes club-to-slot assignments
        // WITHIN pots. It cannot alter entrants, fixture counts, venues, or
        // seeding pots. No nonzero-cost (illegal) draw is ever returned.
        for step in 0..16_000 {
            if cost == 0 {
                return Some(
                    template
                        .into_iter()
                        .map(|round| {
                            round
                                .into_iter()
                                .map(|(h, a)| (assignment[h], assignment[a]))
                                .collect()
                        })
                        .collect(),
                );
            }
            let temperature = 0.2 + 3.8 * (1.0 - (step % 3_000) as f32 / 3_000.0);
            if !switches.is_empty() && rng.gen_range(0..4) == 0 {
                let (r, i, j) = switches[rng.gen_range(0..switches.len())];
                let (h, a) = template[r][i];
                let (g, b) = template[r][j];
                if h == b || g == a || adjacent[h].contains(&b) || adjacent[g].contains(&a) {
                    continue;
                }
                template[r][i] = (h, b);
                template[r][j] = (g, a);
                let mut trial = vec![Vec::new(); 36];
                for &(home, away) in template.iter().flatten() {
                    trial[home].push(away);
                    trial[away].push(home);
                }
                let (next, next_faults) = association_cost(&assignment, &trial, &association);
                if next <= cost
                    || rng.gen::<f32>() < ((cost as f32 - next as f32) / temperature).exp()
                {
                    adjacent = trial;
                    cost = next;
                    faults = next_faults;
                } else {
                    template[r][i] = (h, a);
                    template[r][j] = (g, b);
                }
                continue;
            }
            let broken: Vec<_> = (0..36).filter(|&slot| faults[slot] > 0).collect();
            let mut a = broken[rng.gen_range(0..broken.len())];
            // An opponent-association overflow belongs to the neighbours, not
            // just the club whose row reports it. Moving only that reporting
            // club can never change the countries of its eight opponents.
            if rng.gen::<bool>() {
                a = adjacent[a][rng.gen_range(0..adjacent[a].len())];
            }
            let b = a / 9 * 9 + rng.gen_range(0..9);
            if a == b {
                continue;
            }
            assignment.swap(a, b);
            let (next, next_faults) = association_cost(&assignment, &adjacent, &association);
            if next <= cost || rng.gen::<f32>() < ((cost as f32 - next as f32) / temperature).exp()
            {
                cost = next;
                faults = next_faults;
            } else {
                assignment.swap(a, b);
            }
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use rand_pcg::Pcg64Mcg;

    #[test]
    fn six_entrant_association_rollover_needs_cross_pot_rebalancing() {
        // Association/pot identities captured at seed 8675309's 2027 rollover.
        // Club names, ratings, results, and the season engine are unnecessary
        // to reproduce the failed legal-draw search.
        let mut associations = [
            "England",
            "France",
            "Spain",
            "England",
            "England",
            "England",
            "Spain",
            "Germany",
            "Italy",
            "England",
            "Spain",
            "Germany",
            "Germany",
            "Italy",
            "Italy",
            "Spain",
            "Greece",
            "Italy",
            "Spain",
            "England",
            "France",
            "Turkey",
            "Turkey",
            "France",
            "Portugal",
            "Czech Republic",
            "Holland",
            "Germany",
            "Belgium",
            "Holland",
            "Ukraine",
            "Croatia",
            "Sweden",
            "Switzerland",
            "Finland",
            "Austria",
        ];
        // Six English clubs require twelve edges to every pot. With four
        // English clubs in pot one, only five other clubs can supply ten.
        assert!(league_phase(&associations, &mut Pcg64Mcg::new(1)).is_none());
        associations.swap(5, 10);
        for seed in 1..=8 {
            assert!(
                league_phase(&associations, &mut Pcg64Mcg::new(seed)).is_some(),
                "rebalanced rollover field failed at draw seed {seed}"
            );
        }
    }

    #[test]
    fn fixture_template_matches_its_reproducible_generator() {
        let template = generate_template(&mut Pcg64Mcg::new(17)).expect("template");
        let generated: std::collections::HashSet<_> = template
            .into_iter()
            .flatten()
            .map(|(h, a)| (h.min(a), h.max(a)))
            .collect();
        let retained: std::collections::HashSet<_> = seeded_template(&mut Pcg64Mcg::new(17))
            .into_iter()
            .flatten()
            .map(|(h, a)| (h.min(a), h.max(a)))
            .collect();
        assert_eq!(generated, retained);
    }

    #[test]
    fn protected_draw_holds_across_seeds() {
        // Four feasible pots, not six same-association clubs in a nine-team
        // pot (which cannot provide two distinct protected opponents each).
        let associations: Vec<String> = (0..36)
            .map(|i| ((i * 5 + i / 9) % 11).to_string())
            .collect();
        let refs: Vec<_> = associations.iter().map(String::as_str).collect();
        for seed in 0..32 {
            let result = league_phase(&refs, &mut Pcg64Mcg::new(seed + 1)).expect("feasible draw");
            let mut met = vec![vec![false; 36]; 36];
            let mut counts = vec![std::collections::HashMap::new(); 36];
            let mut home = vec![0; 36];
            let mut pot_home = vec![[0; 4]; 36];
            let mut pot_away = vec![[0; 4]; 36];
            for round in result {
                assert_eq!(round.len(), 18);
                let mut used = std::collections::HashSet::new();
                for (h, a) in round {
                    assert!(used.insert(h) && used.insert(a));
                    assert_ne!(refs[h], refs[a]);
                    assert!(!met[h][a]);
                    met[h][a] = true;
                    met[a][h] = true;
                    *counts[h].entry(refs[a]).or_insert(0) += 1;
                    *counts[a].entry(refs[h]).or_insert(0) += 1;
                    home[h] += 1;
                    pot_home[h][a / 9] += 1;
                    pot_away[a][h / 9] += 1;
                }
            }
            for i in 0..36 {
                assert_eq!(home[i], 4);
                assert_eq!(pot_home[i], [1; 4]);
                assert_eq!(pot_away[i], [1; 4]);
                assert_eq!(met[i].iter().filter(|&&x| x).count(), 8);
                assert!(counts[i].values().all(|&n| n <= 2));
            }
        }
    }

    #[test]
    fn impossible_association_mix_fails_closed() {
        let mut refs = vec!["A"; 16];
        refs.extend(std::iter::repeat("B").take(7));
        refs.extend(std::iter::repeat("C").take(8));
        refs.extend(std::iter::repeat("D").take(4));
        refs.push("E");
        assert!(league_phase(&refs, &mut Pcg64Mcg::new(17)).is_none());
    }
}
