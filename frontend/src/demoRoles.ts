import type { Role } from "./api/types";
import type { Key } from "./i18n";

export const roleLabels: Record<Role, Key> = {
  staff: "shell.staff_nav",
  senior: "staff.today.col.senior",
  family: "staff.case.family",
  volunteer: "staff.tasks.col.volunteer",
  donor: "staff.stock.col.donor",
};

// Opt-in, local Vite rehearsals only. The public build has neither this entry point nor any sign-in shortcuts.
export const rehearsal = import.meta.env.DEV && import.meta.env.VITE_REHEARSAL === "true";
export const classroom = import.meta.env.VITE_CLASSROOM === "true";

export const cast = rehearsal ? [
  { role: "staff", name: "Priya Nair", id: "staff@example.com" }, // i18n-ignore: fictional account name
  { role: "senior", name: "Tan Ah Mei", id: "80000001" }, // i18n-ignore: fictional account name
  { role: "family", name: "Lim Mei Ling", id: "meiling@example.com" }, // i18n-ignore: fictional account name
  { role: "volunteer", name: "Ahmad Ismail", id: "ahmad@example.com" }, // i18n-ignore: fictional account name
  { role: "donor", name: "Grace Chua", id: "donor@example.com" }, // i18n-ignore: fictional account name
] as const : [];
