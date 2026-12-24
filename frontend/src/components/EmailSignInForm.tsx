import { Check, Eye, EyeOff } from 'lucide-react';
import { useEffect, useId, useState, type FormEvent } from 'react';
import { useEmailSignIn, type EmailSignInMode, type SignInOptions } from '../hooks/useGoogleSignIn';
import { requestPasswordReset } from '../services/api';
import { ApiError, isApiError } from '../services/apiError';
import {
  forgetPendingRegistration,
  pendingRegistrationEmail,
  rememberPendingRegistration,
} from '../services/pendingRegistration';
import { errorMessage } from '../utils/errors';
import Field, { FormError } from './Field';

const MIN_PASSWORD_LENGTH = 8;
const CODE_LENGTH = 6;
const EMAIL_SHAPE = /^[^@\s]+@[^@\s.]+(\.[^@\s.]+)+$/;

interface EmailSignInFormProps {
  /**
   * Crear cuenta, entrar o «auto»: un solo «Continuar» que entra si el email y la contraseña son de
   * una cuenta y, si no, empieza a crearla con el código del correo (ver submit).
   */
  mode: EmailSignInMode | 'auto';
  /** Adónde ir al entrar (ver {@link SignInOptions}). */
  signInOptions?: SignInOptions;
  /** Después de entrar (por ejemplo, para cerrar el diálogo o unirse a la liga). */
  onSignedIn?: () => void | Promise<void>;
  /** El navegador ofrece las llaves de acceso en el autocompletado del email. */
  passkeyAutofill?: boolean;
  /** Antes de enviar, para cancelar la llave del autocompletado. */
  onBeforeSubmit?: () => void;
  /** Al pasar al código o a «¿Has olvidado la contraseña?» (el panel oculta lo demás). */
  onStepChange?: (step: Step) => void;
  /** Dentro de la tarjeta de acceso común (.fam-access): sus campos, botones y errores. */
  family?: boolean;
}

export type Step = 'form' | 'code' | 'forgot';

const codeLengthError = `El código tiene ${CODE_LENGTH} cifras.`;
const missingPasswordError = 'Escribe la contraseña que elegiste.';
const wrongCodeOrPasswordError = 'El código o la contraseña no son correctos.';
const emailShapeError = 'Escribe un email válido, como nombre@ejemplo.com.';
const linkButton =
  'bg-transparent border-0 p-0 text-inherit underline cursor-pointer text-[0.8125rem] min-h-11';

/** Clases de cada pieza: las de la app (vidrio) o las de la tarjeta de acceso común. */
interface Ui {
  form: string;
  title: string;
  text: string;
  hint: string;
  lede: string;
  input: string;
  codeInput: string;
  password: string;
  toggle: string;
  forgot: string;
  ok: string;
  primary: string;
  secondary: string;
  inlineLink: string;
}

const GLASS: Ui = {
  form: 'flex flex-col gap-3 text-left w-full',
  title: 'm-0 text-[1rem] font-bold text-center',
  text: 'm-0 text-[0.875rem] leading-[1.45]',
  hint: 'm-0 text-[0.75rem] text-muted leading-[1.4]',
  lede: 'm-0 text-[0.8125rem] text-muted leading-[1.4]',
  input: 'glass-input font-normal',
  codeInput: 'glass-input font-normal text-center text-[1.5rem] tracking-[0.4em]',
  password: 'flex gap-1.5',
  toggle: 'glass-btn text-[0.8125rem] px-2.5 min-h-11 font-normal inline-flex items-center gap-1',
  forgot: `self-end ${linkButton}`,
  ok: 'panel-in m-0 text-[0.8125rem] text-[var(--hit)]',
  primary: 'glass-btn primary-btn font-bold min-h-11',
  secondary: 'glass-btn min-h-11 text-[0.875rem]',
  inlineLink: linkButton,
};

const FAMILY: Ui = {
  form: 'fam-access__form',
  title: 'fam-access__step',
  text: 'fam-access__sub',
  hint: 'fam-access__hint',
  lede: 'fam-access__hint',
  input: 'fam-access__input',
  codeInput: 'fam-access__input',
  password: 'fam-access__password',
  toggle: 'fam-access__btn fam-access__toggle',
  forgot: 'fam-access__forgot',
  ok: 'fam-access__hint',
  primary: 'fam-access__btn fam-access__btn--primary',
  secondary: 'fam-access__btn',
  inlineLink: 'fam-access__forgot',
};

/**
 * Email y contraseña para entrar o crear la cuenta. Crearla pide después el código de 6 cifras que
 * llega al email: la cuenta solo existe al escribirlo.
 */
export default function EmailSignInForm({
  mode,
  signInOptions = {},
  onSignedIn,
  passkeyAutofill = false,
  onBeforeSubmit,
  onStepChange,
  family = false,
}: EmailSignInFormProps) {
  const ui = family ? FAMILY : GLASS;
  const id = useId();
  const { signIn, confirm } = useEmailSignIn(signInOptions);
  // Vuelve de mirar el correo con la página recargada: sigue en el código en vez de empezar.
  const [resumedEmail] = useState(() => (mode === 'login' ? null : pendingRegistrationEmail()));
  const [email, setEmail] = useState(resumedEmail ?? '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Campo culpable del último error de validación: lo marca aria-invalid (sacudida de O8).
  const [invalidField, setInvalidField] = useState<'email' | 'password' | null>(null);
  const [step, setStepState] = useState<Step>(resumedEmail ? 'code' : 'form');
  // Al volver del código o del «olvidé» el formulario entra desde la izquierda (T09).
  const [cameBack, setCameBack] = useState(false);
  const registering = mode === 'register';
  const auto = mode === 'auto';

  // El panel oculta lo demás también cuando se empieza en el código.
  useEffect(() => {
    if (resumedEmail) onStepChange?.('code');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al montar
  }, []);

  const setStep = (next: Step) => {
    if (next === 'code') rememberPendingRegistration(email.trim());
    else forgetPendingRegistration();
    setError('');
    setInvalidField(null);
    setStepState(next);
    setCameBack(next === 'form');
    onStepChange?.(next);
  };

  if (step === 'forgot') {
    return <ForgotPasswordForm ui={ui} initialEmail={email} onBack={() => setStep('form')} />;
  }

  if (step === 'code') {
    return (
      <CodeForm
        ui={ui}
        email={email.trim()}
        password={password}
        onPassword={setPassword}
        askPassword={resumedEmail !== null}
        onConfirm={async (code) => {
          await confirm(email.trim(), code, password);
          forgetPendingRegistration();
          await onSignedIn?.();
        }}
        onResend={async () => {
          await signIn('register', email.trim(), password);
          rememberPendingRegistration(email.trim());
        }}
        onBack={() => setStep('form')}
      />
    );
  }

  const validate = (): { message: string; field: 'email' | 'password' } | null => {
    const trimmed = email.trim();
    if (!trimmed) return { message: 'Escribe tu email.', field: 'email' };
    if (!EMAIL_SHAPE.test(trimmed)) {
      return { message: 'Escribe un email válido, como nombre@ejemplo.com.', field: 'email' };
    }
    if (!password) return { message: 'Escribe tu contraseña.', field: 'password' };
    if (registering && password.length < MIN_PASSWORD_LENGTH) {
      return {
        message: `La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres.`,
        field: 'password',
      };
    }
    return null;
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const problem = validate();
    if (problem) {
      setError(problem.message);
      setInvalidField(problem.field);
      return;
    }
    onBeforeSubmit?.();
    setBusy(true);
    setError('');
    setInvalidField(null);
    try {
      if (auto) {
        await continueAuto();
        return;
      }
      const result = await signIn(mode, email.trim(), password);
      if (result === 'code-sent') {
        setStep('code');
        return;
      }
      await onSignedIn?.();
    } catch (cause) {
      setError(
        errorMessage(
          cause,
          registering ? 'No se ha podido crear la cuenta.' : 'No se ha podido iniciar sesión.',
        ),
      );
    } finally {
      setBusy(false);
    }
  };

  /**
   * Entra si el email y la contraseña son de una cuenta. Si no (el servidor no dice si el email existe,
   * para no revelarlo), con una contraseña válida para crear cuenta se pide el alta: al email le llega
   * el código o, si ya tenía cuenta, un aviso de que la tiene. La pantalla del código cuenta los dos casos.
   */
  const continueAuto = async () => {
    try {
      await signIn('login', email.trim(), password);
      await onSignedIn?.();
      return;
    } catch (cause) {
      if (!isApiError(cause, 401)) throw cause;
      if (password.length < MIN_PASSWORD_LENGTH) {
        throw new ApiError(
          401,
          `${cause.message} Para crear una cuenta nueva, la contraseña necesita al menos ${MIN_PASSWORD_LENGTH} caracteres.`,
        );
      }
      try {
        const result = await signIn('register', email.trim(), password);
        if (result === 'code-sent') {
          setStep('code');
          return;
        }
        await onSignedIn?.();
      } catch (registerCause) {
        // Sin correo configurado, el alta de un email con cuenta da 409: era la contraseña.
        throw isApiError(registerCause, 409) ? cause : registerCause;
      }
    }
  };

  const longEnough = password.length >= MIN_PASSWORD_LENGTH;

  return (
    <form
      className={`${ui.form}${cameBack ? ' slide-from-left' : ''}`}
      onSubmit={(event) => void submit(event)}
      aria-label={
        registering
          ? 'Crear cuenta con email'
          : auto
            ? 'Entrar o crear cuenta con email'
            : 'Entrar con email'
      }
      noValidate
    >
      <Field id={`${id}-email`} label="Email">
        {(control) => (
          <input
            {...control}
            type="email"
            inputMode="email"
            autoComplete={
              registering ? 'email' : passkeyAutofill ? 'username webauthn' : 'username'
            }
            autoCapitalize="none"
            spellCheck={false}
            required
            maxLength={254}
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            aria-invalid={invalidField === 'email' ? true : undefined}
            className={ui.input}
          />
        )}
      </Field>
      <Field
        id={`${id}-password`}
        label="Contraseña"
        hint={
          registering ? (
            <span className={longEnough ? 'text-[var(--hit)]' : undefined}>
              {longEnough ? (
                <>
                  <span className="icon-swap inline-flex align-middle mr-1">
                    <Check size={12} strokeWidth={3} aria-hidden="true" />
                  </span>
                  Longitud correcta. Evita las contraseñas fáciles de adivinar.
                </>
              ) : (
                `Al menos ${MIN_PASSWORD_LENGTH} caracteres${password ? ` (llevas ${password.length})` : ''}.`
              )}
            </span>
          ) : undefined
        }
      >
        {(control) => (
          <span className={ui.password}>
            <input
              {...control}
              type={showPassword ? 'text' : 'password'}
              autoComplete={registering ? 'new-password' : 'current-password'}
              required
              minLength={registering ? MIN_PASSWORD_LENGTH : undefined}
              maxLength={72}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              aria-invalid={invalidField === 'password' ? true : undefined}
              className={family ? ui.input : `${ui.input} flex-1 min-w-0`}
            />
            <button
              type="button"
              className={ui.toggle}
              aria-pressed={showPassword}
              aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
              onClick={() => setShowPassword((shown) => !shown)}
            >
              <span key={showPassword ? 'on' : 'off'} className="icon-swap inline-flex">
                {showPassword ? (
                  <EyeOff size={family ? 16 : 14} aria-hidden="true" />
                ) : (
                  <Eye size={family ? 16 : 14} aria-hidden="true" />
                )}
              </span>
              {showPassword ? 'Ocultar' : 'Mostrar'}
            </button>
          </span>
        )}
      </Field>
      {!registering && (
        <button type="button" className={ui.forgot} onClick={() => setStep('forgot')}>
          ¿Has olvidado tu contraseña?
        </button>
      )}
      {error && <FormError>{error}</FormError>}
      <button type="submit" className={ui.primary} disabled={busy}>
        {busy
          ? 'Un momento…'
          : registering
            ? 'Crear cuenta'
            : auto
              ? 'Continuar'
              : 'Iniciar sesión'}
      </button>
    </form>
  );
}

interface CodeFormProps {
  ui: Ui;
  email: string;
  password: string;
  onPassword: (password: string) => void;
  /** La página se recargó en este paso y la contraseña no se guarda: hay que volver a escribirla. */
  askPassword: boolean;
  onConfirm: (code: string) => Promise<void>;
  onResend: () => Promise<unknown>;
  onBack: () => void;
}

/** Segundo paso del registro: el código de 6 cifras que llega al email. */
function CodeForm({
  ui,
  email,
  password,
  onPassword,
  askPassword,
  onConfirm,
  onResend,
  onBack,
}: CodeFormProps) {
  const id = useId();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [resent, setResent] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const digits = code.replace(/\D/g, '');
    if (digits.length !== CODE_LENGTH) {
      setError(codeLengthError);
      return;
    }
    if (!password) {
      setError(missingPasswordError);
      return;
    }
    setBusy(true);
    setError('');
    try {
      await onConfirm(digits);
    } catch (cause) {
      // El servidor no dice cuál de los dos falla; un código caducado llega como 410.
      setError(
        askPassword && isApiError(cause, 400)
          ? wrongCodeOrPasswordError
          : errorMessage(cause, 'No se ha podido crear la cuenta.'),
      );
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    setError('');
    setResent(false);
    if (!password) {
      setError(missingPasswordError);
      return;
    }
    try {
      await onResend();
      setResent(true);
    } catch (cause) {
      setError(errorMessage(cause, 'No se ha podido mandar otro código.'));
    }
  };

  return (
    <form
      className={`${ui.form} slide-from-right`}
      onSubmit={(event) => void submit(event)}
      aria-labelledby={`${id}-title`}
      noValidate
    >
      <h4 id={`${id}-title`} className={ui.title}>
        Revisa tu correo
      </h4>
      <p className={ui.text}>
        Te hemos mandado un código de {CODE_LENGTH} cifras a <strong>{email}</strong>. Escríbelo
        para terminar de crear tu cuenta.
      </p>
      <Field id={`${id}-code`} label="Código">
        {(control) => (
          <input
            {...control}
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9 ]*"
            maxLength={CODE_LENGTH + 2}
            value={code}
            onChange={(event) => setCode(event.target.value)}
            aria-invalid={error === codeLengthError ? true : undefined}
            className={ui.codeInput}
            autoFocus
          />
        )}
      </Field>
      {askPassword && (
        <Field id={`${id}-password`} label="La contraseña que elegiste">
          {(control) => (
            <input
              {...control}
              type="password"
              autoComplete="new-password"
              maxLength={72}
              value={password}
              onChange={(event) => onPassword(event.target.value)}
              aria-invalid={error === missingPasswordError ? true : undefined}
              className={ui.input}
            />
          )}
        </Field>
      )}
      {error && <FormError>{error}</FormError>}
      {resent && !error && (
        <p role="status" className={ui.ok}>
          Te hemos mandado otro código.
        </p>
      )}
      <button type="submit" className={ui.primary} disabled={busy}>
        {busy ? 'Un momento…' : 'Crear cuenta'}
      </button>
      <p className={ui.hint}>
        Caduca en 15 minutos. ¿No te llega? Mira en spam o{' '}
        <button type="button" className={ui.inlineLink} onClick={() => void resend()}>
          pide otro
        </button>
        . Si ya tenías cuenta con este email, te llegará un aviso para entrar en vez del código.
      </p>
      <button type="button" className={ui.secondary} onClick={onBack}>
        Cambiar el email
      </button>
    </form>
  );
}

interface ForgotPasswordFormProps {
  ui: Ui;
  initialEmail: string;
  onBack: () => void;
}

/** Pide el enlace para cambiar la contraseña. El mensaje es el mismo exista o no la cuenta. */
function ForgotPasswordForm({ ui, initialEmail, onBack }: ForgotPasswordFormProps) {
  const id = useId();
  const [email, setEmail] = useState(initialEmail);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    if (!EMAIL_SHAPE.test(email.trim())) {
      setError(emailShapeError);
      return;
    }
    setBusy(true);
    setError('');
    try {
      await requestPasswordReset(email.trim());
      setSent(true);
    } catch (cause) {
      setError(errorMessage(cause, 'No se ha podido mandar el enlace.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className={`${ui.form} slide-from-right`}
      onSubmit={(event) => void submit(event)}
      aria-labelledby={`${id}-title`}
      noValidate
    >
      <h4 id={`${id}-title`} className={ui.title}>
        Cambiar la contraseña
      </h4>
      {sent ? (
        <p role="status" className={ui.text}>
          Si hay una cuenta con ese email, te llegará un correo: con un enlace para cambiar la
          contraseña o, si entras con Google o Apple, con cómo entrar. El enlace caduca en 30
          minutos; mira también en spam.
        </p>
      ) : (
        <>
          <p className={ui.lede}>Te mandamos un enlace a tu email para que pongas una nueva.</p>
          <Field id={`${id}-email`} label="Email">
            {(control) => (
              <input
                {...control}
                type="email"
                inputMode="email"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                required
                maxLength={254}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                aria-invalid={error === emailShapeError ? true : undefined}
                className={ui.input}
              />
            )}
          </Field>
          {error && <FormError>{error}</FormError>}
          <button type="submit" className={ui.primary} disabled={busy}>
            {busy ? 'Un momento…' : 'Mandar enlace'}
          </button>
        </>
      )}
      <button type="button" className={ui.secondary} onClick={onBack}>
        Volver
      </button>
    </form>
  );
}
