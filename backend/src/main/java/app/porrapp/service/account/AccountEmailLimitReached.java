package app.porrapp.service.account;

/** Se ha llegado al tope de correos de la cuenta en una hora: nadie puede registrarse ni recuperar la contraseña. */
public record AccountEmailLimitReached(int maxPerHour) {
}
