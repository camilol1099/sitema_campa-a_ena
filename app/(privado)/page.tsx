import { redirect } from "next/navigation";

// Esta página solo redirige tras verificar la sesión en el layout.
export const instant = false;

export default function Inicio() {
  redirect("/panel");
}
