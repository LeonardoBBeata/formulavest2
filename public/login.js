const API = window.location.origin;

let loginEmail = "";
let loginSenha = "";
let cadastroEmail = "";
let loginResendTimer = null;

function iniciarEsperaReenvioLogin() {
  const button = document.getElementById("reenviar-login-btn");
  if (!button) return;
  window.clearInterval(loginResendTimer);
  let remaining = 30;
  button.disabled = true;
  button.textContent = `Reenviar em ${remaining}s`;
  loginResendTimer = window.setInterval(() => {
    remaining -= 1;
    if (remaining <= 0) {
      window.clearInterval(loginResendTimer);
      loginResendTimer = null;
      button.disabled = false;
      button.textContent = "Reenviar código";
      return;
    }
    button.textContent = `Reenviar em ${remaining}s`;
  }, 1000);
}

function isAdminRole(role) {
  return ['formulavest_master', 'empresa_admin', 'diretor', 'coordenador'].includes(role);
}

function mostrar(id) {
  document
    .querySelectorAll(".card")
    .forEach(c =>
      c.classList.add(
        "hidden"
      )
    );

  document
    .getElementById(id)
    .classList.remove(
      "hidden"
    );
}

// ======================
// ABRIR CADASTRO
// ======================

document
  .getElementById(
    "abrir-cadastro"
  )
  .onclick = () => {
    mostrar(
      "cadastro-box"
    );
  };

// ======================
// ABRIR RECUPERAR
// ======================

document
  .getElementById(
    "abrir-recuperar"
  )
  .onclick = () => {
    mostrar(
      "recuperar-box"
    );
  };

// ======================
// VOLTAR LOGIN
// ======================

document
  .querySelectorAll(
    ".voltar-login"
  )
  .forEach(btn => {
    btn.onclick = () => {
      if (btn.classList.contains("voltar-login")) {
        window.clearInterval(loginResendTimer);
        loginResendTimer = null;
        const resendButton = document.getElementById("reenviar-login-btn");
        if (resendButton) {
          resendButton.disabled = false;
          resendButton.textContent = "Reenviar código";
        }
      }
      mostrar(
        "login-box"
      );
    };
  });

// ======================
// LOGIN PASSO 1
// ======================

document.getElementById("login-box").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = document.getElementById("login-btn");
  loginEmail = document.getElementById("login-email").value.trim();
  loginSenha = document.getElementById("login-senha").value;

  if (!loginEmail || !loginSenha) {
    alert("Digite seu e-mail e sua senha para continuar.");
    return;
  }

  button.disabled = true;
  button.textContent = "Verificando...";
  try {
    const res = await fetch(`${API}/login-iniciar`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: loginEmail, senha: loginSenha })
    });
    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      alert(data.error || "Não foi possível iniciar a sessão.");
      return;
    }

    mostrar("codigo-login-box");
    const avisoLogin = document.getElementById("codigo-login-aviso");
    if (avisoLogin) {
      avisoLogin.textContent = data.dev_codigo
        ? `Modo temporário: o envio de e-mail está desativado. Seu código é ${data.dev_codigo}.`
        : "Digite o código enviado para seu e-mail.";
      avisoLogin.classList.remove("hidden");
    }
    iniciarEsperaReenvioLogin();
    document.getElementById("codigo-login").focus();
  } catch (error) {
    console.error(error);
    alert("Não foi possível conectar ao servidor. Tente novamente.");
  } finally {
    button.disabled = false;
    button.textContent = "Entrar";
  }
});

// ======================
// LOGIN PASSO 2
// ======================

document
  .getElementById(
    "confirmar-login-btn"
  )
  .onclick = async () => {
    const codigo =
      document.getElementById(
        "codigo-login"
      ).value;
    const button = document.getElementById("confirmar-login-btn");
    if (!/^\d{6}$/.test(codigo.trim())) {
      alert("Digite o código enviado para seu e-mail.");
      return;
    }

    button.disabled = true;
    button.textContent = "Confirmando...";
    try {
      const res = await fetch(`${API}/login-confirmar`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: loginEmail, senha: loginSenha, codigo })
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        alert(data.error || "Não foi possível confirmar o login.");
        return;
      }

      localStorage.setItem("auth_session", "1");
      if (data.role === "professor") {
        location.href = "/professor.html";
      } else if (isAdminRole(data.role)) {
        location.href = "/admin.html";
      } else {
        location.href = "/index.html";
      }
    } catch (error) {
      console.error(error);
      alert("Não foi possível conectar ao servidor. Tente novamente.");
    } finally {
      button.disabled = false;
      button.textContent = "Confirmar";
    }
  };

document.getElementById("reenviar-login-btn").onclick = async () => {
  const button = document.getElementById("reenviar-login-btn");
  button.disabled = true;
  button.textContent = "Enviando...";
  try {
    const res = await fetch(`${API}/login-iniciar`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: loginEmail, senha: loginSenha })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Não foi possível reenviar o código.");

    const aviso = document.getElementById("codigo-login-aviso");
    if (aviso) {
      aviso.textContent = data.dev_codigo
        ? `Modo temporário: o envio de e-mail está desativado. Seu novo código é ${data.dev_codigo}.`
        : "Enviamos um novo código para seu e-mail.";
    }
    iniciarEsperaReenvioLogin();
  } catch (error) {
    button.disabled = false;
    button.textContent = "Reenviar código";
    alert(error.message || "Não foi possível reenviar o código.");
  }
};

// ======================
// CADASTRO
// ======================

document
  .getElementById(
    "cadastro-btn"
  )
  .onclick = async () => {
    const btn =
      document.getElementById(
        "cadastro-btn"
      );

    btn.disabled = true;
    btn.textContent =
      "Cadastrando...";

    try {
      const username =
        document.getElementById(
          "cadastro-user"
        ).value;

      cadastroEmail =
        document.getElementById(
          "cadastro-email"
        ).value;

      const senha =
        document.getElementById(
          "cadastro-senha"
        ).value;

      const res =
        await fetch(
          `${API}/register`,
          {
            method: "POST",
            headers: {
              "Content-Type":
                "application/json"
            },
            body:
              JSON.stringify({
                username,
                email:
                  cadastroEmail,
                senha
              })
          }
        );

      let data = {};
      try {
        data = await res.json();
      } catch {
        data = {};
      }

      if (!res.ok) {
        alert(
          data.error ||
          "Erro ao cadastrar"
        );
        return;
      }

      const aviso = document.getElementById('codigo-aviso');
      if (aviso) {
        aviso.textContent = data.dev_codigo
          ? `Modo temporário: o email está desativado. Seu código de verificação é ${data.dev_codigo}.`
          : 'Enviamos um código de verificação para o seu e-mail.';
        aviso.classList.remove('hidden');
      }

      mostrar(
        "codigo-cadastro-box"
      );

    } catch (err) {
      console.error(err);
      alert(
        "Nao foi possivel conectar ao servidor. Confira se o npm run dev esta rodando."
      );
    } finally {
      btn.disabled = false;
      btn.textContent =
        "Cadastrar";
    }
  };

document.getElementById('reenviar-cadastro-btn').onclick = async () => {
  if (!cadastroEmail) return;
  const button = document.getElementById('reenviar-cadastro-btn');
  button.disabled = true;
  try {
    const res = await fetch(`${API}/reenviar-verificacao`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: cadastroEmail })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Não foi possível reenviar o código');
    const aviso = document.getElementById('codigo-aviso');
    if (aviso) {
      aviso.textContent = data.dev_codigo
        ? `Modo temporário: o email está desativado. Seu novo código é ${data.dev_codigo}.`
        : 'Novo código enviado para seu email.';
      aviso.classList.remove('hidden');
    }
  } catch (err) {
    alert(err.message || 'Não foi possível reenviar o código');
  } finally {
    button.disabled = false;
  }
};

// ======================
// CONFIRMAR CADASTRO
// ======================

document
  .getElementById(
    "confirmar-cadastro-btn"
  )
  .onclick = async () => {

    const codigo =
      document.getElementById(
        "codigo-cadastro"
      ).value;

    const res =
      await fetch(
        `${API}/verificar-email`,
        {
          method: "POST",
          headers: {
            "Content-Type":
              "application/json"
          },
          body:
            JSON.stringify({
              email:
                cadastroEmail,
              codigo
            })
        }
      );

    let data = {};
    try {
      data = await res.json();
    } catch {
      data = {};
    }

    if (!res.ok) {
      alert(
        data.error || "Erro ao confirmar cadastro"
      );
      return;
    }

    alert(
      "Conta criada!"
    );

    mostrar(
      "login-box"
    );
  };

// ======================
// RECUPERAR SENHA
// ======================

document
  .getElementById(
    "recuperar-btn"
  )
  .onclick = async () => {
    const email =
      document.getElementById(
        "recuperar-email"
      ).value;
    const button = document.getElementById("recuperar-btn");
    const aviso = document.getElementById("recuperar-aviso");
    if (!email.trim()) {
      alert("Digite o e-mail da sua conta.");
      return;
    }

    button.disabled = true;
    button.textContent = "Enviando...";
    try {
      const res = await fetch(`${API}/forgot-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Não foi possível solicitar a redefinição.");

      aviso.replaceChildren();
      aviso.append(document.createTextNode(data.message || "Se o email existir, enviaremos um link."));
      if (data.dev_link) {
        aviso.append(document.createElement("br"));
        const link = document.createElement("a");
        link.href = data.dev_link;
        link.textContent = "Abrir link de redefinição";
        aviso.append(link);
      }
      aviso.classList.remove("hidden");
    } catch (error) {
      alert(error.message || "Não foi possível solicitar a redefinição.");
    } finally {
      button.disabled = false;
      button.textContent = "Enviar link";
    }
  };
