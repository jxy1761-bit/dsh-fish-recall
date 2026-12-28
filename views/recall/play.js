const tracks = {
  Drift: [
    5000,
    [
      [0.0, 0, 0, 0],
      [0.125, 0.9868, -0.9868, 0.0086],
      [0.13333, 1.0216, -1.1081, 0.0092],
      [0.25, 1.4, -3, 0.0175],
      [0.375, 1.0053, -3.9868, 0.014],
      [0.39167, 0.8784, -4, 0.0123],
      [0.5, 0, -4, 0],
      [0.625, -0.9868, -3.0132, -0.0172],
      [0.63333, -1.0216, -2.8919, -0.0175],
      [0.75, -1.4, -1, -0.0175],
      [0.875, -1.0053, -0.0132, -0.0106],
      [0.88333, -0.9459, 0, -0.0099],
      [1.0, 0, 0, 0],
    ],
  ],
  Delight: [
    3000,
    [
      [0.0, 0, 0, 0],
      [0.125, 0.9783, -2.9348, 0.0341],
      [0.13889, 1.0909, -3.2727, 0.0365],
      [0.25, 2, -6, 0.0524],
      [0.375, 1.0217, -4.0435, 0.0182],
      [0.38889, 0.9091, -3.8182, 0.0159],
      [0.5, 0, -2, 0],
      [0.625, -0.9783, -3.9565, -0.0171],
      [0.63889, -1.0909, -4.1818, -0.0206],
      [0.75, -2, -6, -0.0524],
      [0.875, -1.0217, -3.0652, -0.0353],
      [0.90278, -0.7955, -2.3864, -0.0278],
      [1.0, 0, 0, 0],
    ],
  ],
  Sigh: [
    6000,
    [
      [0.0, 0, 0, 0],
      [0.125, 0, 1, -0.0349],
      [0.25, 0, 2, -0.0524],
      [0.375, 0, 1, -0.0349],
      [0.5, 0, 0, 0],
      [0.75, 0, -2, 0.0175],
      [1.0, 0, 0, 0],
    ],
  ],
  Rest: [
    6000,
    [
      [0.0, 0, 0, 0],
      [0.125, 0, -0.5, 0.0052],
      [0.25, 0, -1.6, 0.0105],
      [0.375, 0, -2, 0.014],
      [0.5, 0, -1.6, 0.0105],
      [0.625, 0, -0.5, 0.0052],
      [0.75, 0, 0, 0],
      [1.0, 0, 0, 0],
    ],
  ],
  Hello: [
    1000,
    [
      [0.0, 0, 0, 0],
      [0.125, 0, 1.875, 0],
      [0.16667, -0.2857, 0.2857, -0.015],
      [0.25, -1, -4, -0.0524],
      [0.375, -1, -7.75, -0.0851],
      [0.41667, -0.7143, -7.7143, -0.0823],
      [0.5, 0, -7, -0.0698],
      [0.625, 0, -3.25, -0.0044],
      [0.66667, 0.2857, -2.1429, 0.01],
      [0.75, 1, 0, 0.0349],
      [0.875, 0.0625, -1.875, 0.0185],
      [0.91667, 0, -1.4286, 0.0125],
      [1.0, 0, 0, 0],
    ],
  ],
  Nod: [
    1000,
    [
      [0.0, 0, 0, 0],
      [0.16667, 0, 1, 0.0175],
      [0.33333, 0, 2, 0.0524],
      [0.5, 0, 1, 0.0349],
      [0.66667, 0, 0, 0],
      [0.83333, 0, -1, -0.0175],
      [1.0, 0, 0, 0],
    ],
  ],
};

const stage = document.getElementById("bookMotion");
const toy = stage.querySelector(".toy");
const raft = toy.querySelector(".raft");
const motion = matchMedia("(prefers-reduced-motion: reduce)");
let lastRun,
  idle,
  timer,
  gesture,
  inView = false,
  alert = false;
const active = () => inView && !document.hidden && !document.querySelector("dialog[open]");
function clip(name, loop = false) {
  if (!active() || motion.matches) return;
  const [duration, frames] = tracks[name];
  return raft.animate(
    frames.map(([offset, x, y, r]) => ({
      offset,
      transform: "translate(" + x + "%," + y + "%) rotate(" + r + "rad)",
    })),
    { duration, iterations: loop ? Infinity : 1 },
  );
}
function restore() {
  clearTimeout(gesture);
  clearTimeout(timer);
  idle?.cancel();
  raft.dataset.pose = alert ? "alert" : "calm";
  if (!active() || motion.matches) return;
  idle = clip(alert ? "Sigh" : "Rest", true);
  if (!alert) timer = setTimeout(() => flip(false), 12500);
}
function flip(manual = true) {
  if (!active()) return;
  clearTimeout(gesture);
  clearTimeout(timer);
  idle?.cancel();
  raft.dataset.pose = "look";
  if (!motion.matches) {
    idle = clip("Nod");
    toy
      .querySelector(".leaf")
      .animate(
        [
          { transform: "perspective(80px) rotateY(0)" },
          { transform: "perspective(80px) rotateY(-175deg)", opacity: 0 },
        ],
        { duration: 395, iterations: 2 },
      );
    toy
      .querySelector(".charm")
      .animate(
        [
          { transform: "translateY(0)" },
          { transform: "translateY(-15%) scale(1.1)" },
          { transform: "translateY(0)" },
        ],
        690,
      );
    toy.querySelectorAll(".spark").forEach((star, i) =>
      star.animate(
        [
          { opacity: 0, transform: "translate(0,0) scale(.2)" },
          { opacity: 1, transform: "translate(30%,-70%) scale(1.15)" },
          { opacity: 0, transform: "translate(" + (i === 1 ? -150 : 150) + "%,-165%) scale(.45)" },
        ],
        { duration: 690, delay: 655 + i * 90 },
      ),
    );
  }
  gesture = setTimeout(() => {
    raft.dataset.pose = manual ? "love" : "wave";
    idle?.cancel();
    idle = clip("Hello");
    gesture = setTimeout(restore, 1170);
  }, 765);
}
toy.onclick = () => flip();
window.bookStage = {
  book(at, problem) {
    alert = !!problem;
    const changed = lastRun && at !== lastRun;
    lastRun = at;
    if (changed && !alert) flip(false);
    else restore();
  },
  read: () => flip(false),
};
new IntersectionObserver((items) => {
  inView = items.at(-1).isIntersecting;
  restore();
}).observe(stage);
new MutationObserver(restore).observe(document.body, {
  subtree: true,
  attributes: true,
  attributeFilter: ["open"],
});
document.addEventListener("visibilitychange", restore);
motion.addEventListener("change", restore);
