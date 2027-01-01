const API = window.location.origin;
const params = new URLSearchParams(window.location.search);
const token = params.get("token");

if (!token) {
  document.getElementById("mensagem").textContent = "Token inválido ou expirado. Solicite um novo link.";
  document.getElementById("salvar-btn").disabled = true;
}

document.getElementById("reset-form").addEventListener("submit", async (event) => {
  event.preventDefault();

  const senha = document.getElementById("nova-senha").value;
  const confirmar = document.getElementById("confirmar-senha").value;
  if (senha.length < 8) {
    alert("A senha precisa ter pelo menos 8 caracteres.");
    return;
  }
  if (senha !== confirmar) {
    alert("As senhas não coincidem.");
    return;
  }

  const button = document.getElementById("salvar-btn");
  button.disabled = true;
  button.textContent = "Salvando...";
  try {
    const response = await fetch(`${API}/reset-password`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, senha })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Não foi possível redefinir a senha.");

    document.getElementById("mensagem").textContent = "Senha alterada. Você já pode entrar com a nova senha.";
    window.setTimeout(() => { window.location.href = "/login.html"; }, 1800);
  } catch (error) {
    console.error(error);
    alert(error.message || "Não foi possível redefinir a senha. Tente novamente.");
  } finally {
    button.disabled = false;
    button.textContent = "Salvar nova senha";
  }
});
