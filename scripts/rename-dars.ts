// 🖤 «ضرس» ← «درس» في اسم الصنف (item_name) في ERPNext، والكود زي ما هو. من غير --apply بيعرض بس
// «ضرس» → «درس» in the ERPNext item_name; the code stays. Without --apply it only lists
import { erpFixDarsName, erpPost } from "@/lib/erp";

export async function main() {
  const { message } = await erpPost<{ message: { name: string; item_name: string }[] }>("/api/method/frappe.client.get_list", { doctype: "Item", filters: [["item_name", "like", "%ضرس%"]], fields: ["name", "item_name"], limit_page_length: 0 });
  for (const i of message ?? []) {
    console.log(`${i.name}: ${i.item_name} → ${i.item_name.replace(/ضرس/g, "درس")}`);
    if (!process.argv.includes("--apply")) continue;
    await erpFixDarsName(i.name, i.item_name);
    await new Promise((r) => setTimeout(r, 1500));
  }
}
