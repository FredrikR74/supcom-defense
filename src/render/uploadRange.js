/**
 * Markerar att de första `count` elementen i ett attribut ändrats, så att bara
 * de skickas till grafikkortet i stället för hela den förallokerade bufferten.
 */
export function uploadFirst(attribute, count) {
  attribute.clearUpdateRanges();
  if (count === 0) return;
  attribute.addUpdateRange(0, count * attribute.itemSize);
  attribute.needsUpdate = true;
}
