// Test site actions for the caller fixture: one read, one irreversible write. Records calls on globalThis.
const calls = (globalThis.__crucibleActionCalls ||= []);
export function registerActions(actions) {
  actions.register({
    name: "get_menu", description: "Read the café menu.", effect: "read",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: () => { calls.push("get_menu"); return { ok: true, items: [{ name: "Margherita", price: 9.5 }, { name: "Funghi", price: 11 }] }; },
  });
  actions.register({
    name: "place_order", description: "Place an order. Cannot be undone.", effect: "irreversible",
    inputSchema: { type: "object", properties: { item: { type: "string" } }, required: ["item"], additionalProperties: false },
    execute: ({ item }) => { calls.push(`place_order:${item}`); return { ok: true, order: "ORD-1" }; },
  });
}
