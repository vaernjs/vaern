// Delays outside a signed 32-bit millisecond count run as a zero delay does,
// and each timer's promise jobs run before the next due timer fires.
setTimeout(() => {
  console.log("inf");
  Promise.resolve().then(() => console.log("inf microtask"));
}, Infinity);
setTimeout(() => console.log("zero"), 0);
setTimeout(() => console.log("2^31"), 2 ** 31);
setTimeout(() => console.log("nan"), NaN);
const max = setTimeout(() => console.log("max"), 2 ** 31 - 1);
setTimeout(() => clearTimeout(max), 10);

// Make every timer above due before the event loop first looks.
const until = Date.now() + 20;
while (Date.now() < until) {}
