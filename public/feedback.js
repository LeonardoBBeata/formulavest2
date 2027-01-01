(() => {
  const createStack = () => {
    let stack = document.getElementById("feedback-stack");
    if (stack) return stack;

    stack = document.createElement("div");
    stack.id = "feedback-stack";
    stack.setAttribute("aria-live", "polite");
    stack.setAttribute("aria-relevant", "additions text");
    stack.setAttribute("aria-label", "Avisos do FórmulaVest");
    document.body.appendChild(stack);
    return stack;
  };

  window.alert = (message) => {
    const toast = document.createElement("div");
    toast.className = "feedback-toast";
    toast.setAttribute("role", "status");

    const text = document.createElement("p");
    text.textContent = String(message ?? "");

    const close = document.createElement("button");
    close.type = "button";
    close.className = "feedback-toast-close";
    close.setAttribute("aria-label", "Fechar aviso");
    close.textContent = "×";
    close.addEventListener("click", () => toast.remove());

    toast.append(text, close);
    createStack().appendChild(toast);
    window.setTimeout(() => toast.remove(), 6500);
  };
})();
