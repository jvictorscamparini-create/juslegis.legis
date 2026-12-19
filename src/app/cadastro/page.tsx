import { redirect } from "next/navigation";

// Endereço fácil para criar conta: abre a tela de entrada já em "Criar conta".
export default function SignUpShortcut() {
  redirect("/login?modo=cadastro");
}
