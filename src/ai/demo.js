// Demo mode: no key, no network. Every photo "reads" as the bundled sample receipt, dated today.
import reading from "../demo/reading.json" with { type: "json" };
import meals from "../demo/meals.json" with { type: "json" };

export const demoProvider = (today) => ({
  demo: true,
  where: "",
  readReceipt: async () => ({ ...structuredClone(reading), date: today }),
  suggestMeals: async (stock) => {
    const have = new Set(stock.map((s) => s.key));
    return meals.filter((m) => m.uses.some((k) => have.has(k)));
  },
});
