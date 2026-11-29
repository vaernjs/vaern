// Timers due in the same turn fire by deadline, then in the order they were set.
setTimeout(() => console.log("late"), 20);
for (const name of ["a", "b", "c", "d", "e", "f", "g", "h"]) {
  setTimeout(() => console.log(name), 5);
}
setTimeout(() => console.log("zero"), 0);

// Make every timer above due before the event loop first looks.
const until = Date.now() + 40;
while (Date.now() < until) {}
