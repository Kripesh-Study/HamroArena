// Interval overlap helpers. Buffer-aware overlap treats each interval as
// occupying [start, end + buffer), so two bookings separated by exactly the
// buffer do not conflict, but anything closer does.
function overlaps(aStart, aEnd, bStart, bEnd) {
  return aStart.getTime() < bEnd.getTime() && bStart.getTime() < aEnd.getTime();
}

function overlapsWithBuffer(aStart, aEnd, bStart, bEnd, bufferMinutes = 0) {
  const bufferMs = bufferMinutes * 60 * 1000;
  return (
    aStart.getTime() < bEnd.getTime() + bufferMs &&
    bStart.getTime() < aEnd.getTime() + bufferMs
  );
}

module.exports = { overlaps, overlapsWithBuffer };
