import { describe, expect, it } from "vitest";
import { riskFlags } from "./flags";

describe("riskFlags", () => {
  it.each([
    ["We ship to Canada.", ["shipping"]],
    ["Thanks so much, glad you enjoyed it!", []],
    ["Sorry about that! We'll send a replacement right away.", ["refund", "promise"]],
    ["You can get your money back within 30 days.", ["refund"]],
    ["The S2 is $149 and free shipping applies over $50.", ["price", "shipping"]],
    ["It's 25% off until December 31.", ["discount"]],
    ["The sale does not stack with loyalty points.", ["discount"]],
    ["The pour-over kit is in stock.", ["availability"]],
    ["Is it available in black? Yes, black and white.", ["availability"]],
    ["I’ll confirm with the team and let you know.", ["promise"]], // curly apostrophe, as Groq writes it
    ["Our team will get back to you soon.", ["promise"]],
    ["We will look into it.", ["promise"]],
    // Real Groq drafts from the Task 8 check.
    ["The holiday sale runs through December 31, 2026.", ["discount"]],
    ["Unfortunately we don’t offer price adjustments after a sale has begun.", ["refund", "discount", "price"]],
    ["Yes, we ship to Canada! Orders ship within 2 business days. Check out here: {{link}}", ["shipping"]],
    // Real Groq promises from the Task 10 measurement that the first rule missed.
    ["I’m sorry this happened. Let me check with the team and get back to you.", ["promise"]],
    ["We’re sorry about the delay. Let’s look into your order and get back to you shortly.", ["promise"]],
    ["Let us know the grind size, water temp and brew time you used and we’ll see what we can do.", ["promise"]],
    ["Sorry you’re having trouble with the audio, let’s get this fixed for you.", ["promise"]],
    ["Use a medium-fine grind and 94 C water.", []],
    ["Grab it here: {{link}}", []],
  ])("%j -> %j", (text, flags) => {
    expect(riskFlags(text)).toEqual(flags);
  });

  it("gives nothing for no reply (spam, or other with nothing to add)", () => {
    expect(riskFlags(null)).toEqual([]);
    expect(riskFlags("")).toEqual([]);
  });

  it("does not flag look-alike words", () => {
    expect(riskFlags("Our shipment of beans was relationship-friendly.")).toEqual([]); // "ship" only as a whole word
    expect(riskFlags("Precise grind settings matter.")).toEqual([]); // not "price"
    expect(riskFlags("That's a promising start!")).toEqual([]); // "promise" needs the whole stem
    expect(riskFlags("We promise it's worth it.")).toEqual(["promise"]);
  });
});
