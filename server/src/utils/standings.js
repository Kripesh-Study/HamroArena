// Compute standings from approved, completed fixtures.
// participants: [{ id, name }] — id is teamId or userId string.
// fixtures: [{ participantAId, participantBId, scoreA, scoreB, status, resultApproved }]
// Scoring: 3 points win, 1 draw, 0 loss. Tie-break: points, scoreDiff, scoreFor, name.
function computeStandings(participants, fixtures) {
  const table = new Map();
  participants.forEach((p) => {
    table.set(String(p.id), {
      participantId: String(p.id),
      name: p.name,
      played: 0,
      wins: 0,
      draws: 0,
      losses: 0,
      points: 0,
      scoreFor: 0,
      scoreAgainst: 0,
      scoreDiff: 0,
      rank: 0,
    });
  });

  fixtures
    .filter((f) => f.status === 'completed' && f.resultApproved)
    .forEach((f) => {
      const a = table.get(String(f.participantAId));
      const b = table.get(String(f.participantBId));
      if (!a || !b) return;
      const scoreA = f.scoreA ?? 0;
      const scoreB = f.scoreB ?? 0;
      a.played += 1; b.played += 1;
      a.scoreFor += scoreA; a.scoreAgainst += scoreB;
      b.scoreFor += scoreB; b.scoreAgainst += scoreA;
      if (scoreA > scoreB) { a.wins += 1; a.points += 3; b.losses += 1; }
      else if (scoreB > scoreA) { b.wins += 1; b.points += 3; a.losses += 1; }
      else { a.draws += 1; b.draws += 1; a.points += 1; b.points += 1; }
    });

  const rows = [...table.values()];
  rows.forEach((r) => { r.scoreDiff = r.scoreFor - r.scoreAgainst; });
  rows.sort((x, y) =>
    y.points - x.points ||
    y.scoreDiff - x.scoreDiff ||
    y.scoreFor - x.scoreFor ||
    String(x.name).localeCompare(String(y.name)));
  rows.forEach((r, i) => { r.rank = i + 1; });
  return rows;
}

module.exports = { computeStandings };
