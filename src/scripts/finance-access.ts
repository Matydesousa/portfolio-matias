import { documentLocale, getUI } from '../i18n/ui';

export function initializeFinanceAccess(): void {
  const trigger = document.querySelector<HTMLButtonElement>(
    '[data-finance-trigger]',
  );
  const dialog = document.getElementById(
    'finance-auth-dialog',
  ) as HTMLDialogElement | null;
  const form = document.getElementById(
    'finance-auth-form',
  ) as HTMLFormElement | null;
  const passwordInput = document.getElementById(
    'finance-password',
  ) as HTMLInputElement | null;
  const errorBox = document.getElementById(
    'finance-auth-error',
  ) as HTMLParagraphElement | null;
  const submitButton =
    form?.querySelector<HTMLButtonElement>('.finance-auth-submit') ?? null;
  const toggleButton = form?.querySelector<HTMLButtonElement>(
    '[data-toggle-password]',
  );

  if (
    !trigger ||
    !dialog ||
    !form ||
    !passwordInput ||
    !errorBox ||
    !submitButton ||
    typeof dialog.showModal !== 'function'
  ) {
    return;
  }

  if (dialog.dataset.initialized === 'true') return;
  dialog.dataset.initialized = 'true';

  const t = getUI(documentLocale());
  const finanzasRoute =
    documentLocale() === 'en' ? '/en/finanzas' : '/finanzas';

  const setError = (message: string, markInvalid = true) => {
    errorBox.textContent = message;
    if (message && markInvalid) {
      passwordInput.setAttribute('aria-invalid', 'true');
    } else {
      passwordInput.removeAttribute('aria-invalid');
    }
  };

  const resetFormState = (hint = '') => {
    passwordInput.value = '';
    passwordInput.type = 'password';
    if (toggleButton) {
      toggleButton.setAttribute('aria-pressed', 'false');
      toggleButton.setAttribute(
        'aria-label',
        toggleButton.dataset.showLabel ?? t.financeShowPassword,
      );
    }
    submitButton.disabled = false;
    submitButton.textContent =
      submitButton.dataset.defaultLabel ?? t.financeSubmit;
    setError(hint, false);
  };

  const openModal = (hint = '') => {
    resetFormState(hint);
    if (!dialog.open) {
      dialog.showModal();
    }
    passwordInput.focus();
  };

  // Fallback para navegadores sin soporte nativo de <dialog closedby="any">.
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    let pressedOutside = false;
    const isOutside = (event: PointerEvent) => {
      const rect = dialog.getBoundingClientRect();
      return (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      );
    };
    dialog.addEventListener('pointerdown', (event) => {
      pressedOutside = isOutside(event);
    });
    dialog.addEventListener('pointerup', (event) => {
      if (pressedOutside && isOutside(event)) {
        dialog.close();
      }
      pressedOutside = false;
    });
  }

  dialog.addEventListener('close', () => {
    dialog.returnValue = '';
    resetFormState();
  });

  dialog
    .querySelectorAll<HTMLButtonElement>('[data-finance-close]')
    .forEach((btn) => {
      btn.addEventListener('click', () => {
        dialog.close('cancel');
      });
    });

  toggleButton?.addEventListener('click', () => {
    const show = passwordInput.type === 'password';
    passwordInput.type = show ? 'text' : 'password';
    toggleButton.setAttribute('aria-pressed', show ? 'true' : 'false');
    toggleButton.setAttribute(
      'aria-label',
      show
        ? (toggleButton.dataset.hideLabel ?? t.financeHidePassword)
        : (toggleButton.dataset.showLabel ?? t.financeShowPassword),
    );
    passwordInput.focus();
  });

  passwordInput.addEventListener('input', () => {
    if (errorBox.textContent) {
      setError('', false);
    }
  });

  trigger.addEventListener('click', async () => {
    if (
      window.location.pathname.startsWith('/finanzas') ||
      window.location.pathname.startsWith('/en/finanzas')
    ) {
      document.getElementById('contenido')?.focus();
      return;
    }

    try {
      const response = await fetch('/api/auth/session', {
        method: 'GET',
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(2500),
      });
      if (response.ok) {
        const data = (await response.json()) as { authenticated?: boolean };
        if (data.authenticated) {
          window.location.assign(finanzasRoute);
          return;
        }
      }
    } catch {
      /* Si la comprobación previa falla, abrimos el diálogo de acceso. */
    }

    openModal();
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const password = passwordInput.value;
    if (!password) {
      setError(t.financePasswordRequired, true);
      passwordInput.focus();
      return;
    }

    submitButton.disabled = true;
    submitButton.textContent =
      submitButton.dataset.loadingLabel ?? t.financeSubmitting;
    setError('', false);

    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ password }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
        authenticated?: boolean;
      };

      if (response.ok && payload.authenticated) {
        window.location.assign(finanzasRoute);
        return;
      }

      if (response.status === 404) {
        setError(t.financeServerUnavailable, true);
      } else {
        setError(payload.error || t.financePasswordRequired, true);
      }
      passwordInput.value = '';
      passwordInput.focus();
    } catch {
      setError(t.financeServerUnavailable, true);
      passwordInput.focus();
    } finally {
      submitButton.disabled = false;
      submitButton.textContent =
        submitButton.dataset.defaultLabel ?? t.financeSubmit;
    }
  });

  const currentUrl = new URL(window.location.href);
  if (currentUrl.searchParams.get('finanzas') === 'auth') {
    currentUrl.searchParams.delete('finanzas');
    const cleanTarget = `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`;
    window.history.replaceState(null, '', cleanTarget);
    openModal(t.financeAuthRequiredHint);
  }
}
