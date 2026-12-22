package app.porrapp.service.account;

import app.porrapp.repository.UserAccountRepository;

import java.util.concurrent.ThreadLocalRandom;

/**
 * Apodo con el que nace una cuenta de la que solo se sabe el email, hasta que su dueño lo cambia al completar el
 * perfil. No sale del email: los miembros de una liga lo ven, y sería enseñarles parte de su dirección.
 */
final class ProvisionalName {

    private ProvisionalName() {
    }

    static String unused(UserAccountRepository users) {
        String name;
        do {
            name = "Jugador " + ThreadLocalRandom.current().nextInt(10_000, 1_000_000);
        } while (users.existsByParticipantNameIgnoreCase(name));
        return name;
    }
}
