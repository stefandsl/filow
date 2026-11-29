import { expect, it } from "vitest";
import { answerTarget } from "./ground";
import { fitTargetCard, targetCardRoom, planFlight, overlapArea } from "./pointer-flight";

it("can show a point even when Windows gives no rectangle", () => {
  const plan = planFlight(null, { x: 25, y: 41 }, [], { width: 400, height: 300 }, 80);
  expect(plan.targetRect).toBeDefined();
});

it("finds the specific element named by a plain answer and rejects duplicate names", () => {
  const march = { name: "March", x1: 0, x2: 100, y1: 0, y2: 50, screen: 1 };
  const question = "Which month had the most orders?";
  const answer = "March had the most orders with 42.";
  expect(answerTarget(question, answer, [march])).toEqual(march);
  expect(answerTarget("Where is the total revenue?", "Total revenue is at the bottom of column C.",
    [{ ...march, name: "C · Revenue" }])).toBeNull();
  expect(answerTarget(question, answer, [march, { ...march, x1: 200, x2: 300 }])).toBeNull();
});

it("keeps the answer card on screen and off the target for 200 seeded layouts", () => {
  let state = 193;
  const rand = (n: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor(state / 2 ** 32 * n);
  };
  for (let i = 0; i < 200; i++) {
    const view = { width: 200 + rand(2000), height: 160 + rand(1200) };
    const left = rand(view.width - 1), top = rand(view.height - 1);
    const target = { left, top, right: left + 1 + rand(view.width - left), bottom: top + 1 + rand(view.height - top) };
    const room = targetCardRoom(target, view);
    const largestArea = Math.max(top * view.width, (view.height - target.bottom) * view.width,
      left * view.height, (view.width - target.right) * view.height);
    expect((room.right - room.left) * (room.bottom - room.top)).toBe(largestArea);
    const card = fitTargetCard(room, { x: rand(view.width), y: rand(view.height) }, {
      width: 60 + rand(640), height: 40 + rand(480),
    });
    const visible = { left: card.x, top: card.y, right: card.x + card.width, bottom: card.y + card.height };
    expect(overlapArea(target, visible)).toBe(0);
    expect(visible.left).toBeGreaterThanOrEqual(room.left);
    expect(visible.top).toBeGreaterThanOrEqual(room.top);
    expect(visible.right).toBeLessThanOrEqual(room.right);
    expect(visible.bottom).toBeLessThanOrEqual(room.bottom);
    expect(room.left).toBeGreaterThanOrEqual(0);
    expect(room.top).toBeGreaterThanOrEqual(0);
    expect(room.right).toBeLessThanOrEqual(view.width);
    expect(room.bottom).toBeLessThanOrEqual(view.height);
    expect(room.right - room.left).toBeGreaterThan(0);
    expect(room.bottom - room.top).toBeGreaterThan(0);
  }
});
