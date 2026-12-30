export interface SavedRep { id: string; name: string; van: string; line: number; live: boolean }
export interface NewRepOptions {
  warehouses: string[];
  boxes: string[]; // Mode of Payment لخزنة مش بتاعة حد - free cash-box modes of payment
  employees: { id: string; name: string }[];
  nextLine: number;
  ids: string[]; // المفاتيح المتاخدة - taken keys
  pending: SavedRep[]; // مستنيين Redeploy - waiting for a redeploy
}
export interface AreaRow { key: string; area: string; repId: string; debt: number; debtors: number; ids: string[] }
export interface AreasPayload { reps: { id: string; name: string; line: string; color: string }[]; areas: AreaRow[] }
