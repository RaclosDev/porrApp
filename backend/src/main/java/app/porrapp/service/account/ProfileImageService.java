package app.porrapp.service.account;

import app.porrapp.service.league.LeagueAdmins;
import app.porrapp.exception.BusinessException;
import app.porrapp.model.League;
import app.porrapp.model.LeagueImage;
import app.porrapp.model.UserAccount;
import app.porrapp.model.UserAvatar;
import app.porrapp.repository.LeagueImageRepository;
import app.porrapp.repository.LeagueRepository;
import app.porrapp.repository.UserAccountRepository;
import app.porrapp.repository.UserAvatarRepository;
import app.porrapp.util.ImageKeys;
import app.porrapp.util.ImageProcessor;
import app.porrapp.util.Thumbnails;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.text.Normalizer;
import java.time.Instant;
import java.util.Locale;
import java.util.Optional;
import java.util.regex.Pattern;

/**
 * Gestión de imágenes de liga, fotos de perfil y nombre público del usuario.
 *
 * <p>Reglas de autorización:
 * <ul>
 *   <li>La imagen de una liga solo puede cambiarla o borrarla el administrador de esa liga.</li>
 *   <li>El perfil (nombre y foto) siempre se resuelve a partir del email autenticado: no existe
 *       ningún parámetro con el que un usuario pueda apuntar al perfil de otro.</li>
 *   <li>El email y el nombre de Google no se tocan nunca.</li>
 * </ul>
 */
@Service
@RequiredArgsConstructor
public class ProfileImageService {

    static final int NAME_MIN = 2;
    static final int NAME_MAX = 30;
    private static final Pattern NAME_PATTERN = Pattern.compile("^[\\p{L}\\p{N}][\\p{L}\\p{N}\\p{M} ._'’-]*$");

    private final LeagueRepository leagueRepository;
    private final LeagueImageRepository leagueImageRepository;
    private final UserAccountRepository userAccountRepository;
    private final UserAvatarRepository userAvatarRepository;
    private final app.porrapp.service.league.ScoreboardRoster scoreboardRoster;
    private final app.porrapp.repository.MembershipRepository membershipRepository;
    private final Thumbnails thumbnails;

    /** Las ligas del usuario, para avisar solo a ellas cuando cambia su nombre o su foto. */
    public java.util.List<Long> leagueIdsOf(Long userId) {
        return membershipRepository.findByUserId(userId).stream().map(m -> m.getId().getLeagueId()).toList();
    }

    /** Imagen lista para servir; {@code stable}: esa dirección siempre dará estos mismos bytes. */
    public record StoredImage(byte[] data, String contentType, Instant updatedAt, boolean stable) {
        public StoredImage(byte[] data, String contentType, Instant updatedAt) {
            this(data, contentType, updatedAt, true);
        }
    }

    // Ligas

    @Transactional
    public League saveLeagueImage(Long groupId, String email, byte[] raw) {
        League league = requireLeagueAdmin(groupId, email);
        ImageProcessor.ProcessedImage image = ImageProcessor.process(raw);
        Instant now = Instant.now();

        LeagueImage leagueImage = leagueImageRepository.findById(league.getId())
                .orElseGet(() -> LeagueImage.builder().leagueId(league.getId()).build());
        leagueImage.setContentType(image.contentType());
        leagueImage.setData(image.data());
        leagueImage.setSizeBytes(image.data().length);
        leagueImage.setUpdatedAt(now);
        leagueImageRepository.save(leagueImage);
        league.setImageUpdatedAt(now);
        league.setImageKey(ImageKeys.newKey());
        return leagueRepository.save(league);
    }

    @Transactional
    public League deleteLeagueImage(Long groupId, String email) {
        League league = requireLeagueAdmin(groupId, email);
        if (leagueImageRepository.existsById(league.getId())) {
            leagueImageRepository.deleteById(league.getId());
        }
        league.setImageUpdatedAt(null);
        league.setImageKey(null);
        return leagueRepository.save(league);
    }

    /**
     * Copia la imagen de una liga a otra (la que la repite). La copia tiene su propia clave: la URL de una
     * no sirve para la otra. Sin imagen en la primera no hace nada.
     */
    @Transactional
    public void copyLeagueImage(League from, League to) {
        LeagueImage source = leagueImageRepository.findById(from.getId()).orElse(null);
        if (source == null || from.getImageUpdatedAt() == null) return;
        Instant now = Instant.now();
        leagueImageRepository.save(LeagueImage.builder()
                .leagueId(to.getId())
                .contentType(source.getContentType())
                .data(source.getData())
                .sizeBytes(source.getSizeBytes())
                .updatedAt(now)
                .build());
        to.setImageUpdatedAt(now);
        to.setImageKey(ImageKeys.newKey());
        leagueRepository.save(to);
    }

    /** Uso interno del servidor (vista previa de una invitación); no comprueba la clave. */
    @Transactional(readOnly = true)
    public Optional<StoredImage> getLeagueImage(Long groupId) {
        return leagueImageRepository.findById(groupId)
                .map(i -> new StoredImage(i.getData(), i.getContentType(), i.getUpdatedAt()));
    }

    @Transactional(readOnly = true)
    public Optional<StoredImage> getLeagueImage(Long groupId, String key) {
        boolean keyOk = leagueRepository.findById(groupId)
                .map(l -> l.getImageUpdatedAt() != null && ImageKeys.matches(l.getImageKey(), key))
                .orElse(false);
        if (!keyOk) return Optional.empty();
        return leagueImageRepository.findById(groupId)
                .map(i -> new StoredImage(i.getData(), i.getContentType(), i.getUpdatedAt()));
    }

    /** La imagen de la liga reducida a ese lado; con un lado no admitido, la original. */
    public Optional<StoredImage> getLeagueImage(Long groupId, String key, Integer side) {
        if (!Thumbnails.supports(side)) return getLeagueImage(groupId, key);
        League league = leagueRepository.findById(groupId).orElse(null);
        if (league == null || league.getImageUpdatedAt() == null || !ImageKeys.matches(league.getImageKey(), key)) {
            return Optional.empty();
        }
        return reduced("liga-" + groupId, key, side, league.getImageUpdatedAt(), () -> getLeagueImage(groupId));
    }

    /**
     * Sin transacción a propósito: reducir la imagen no debe retener una conexión. Si ahora no se puede
     * reducir, sale la original, sin guardarla en el navegador como si fuera la pequeña.
     */
    private Optional<StoredImage> reduced(String owner, String key, int side, Instant updatedAt,
            java.util.function.Supplier<Optional<StoredImage>> original) {
        return thumbnails.of(owner, key, side, () -> original.get().map(StoredImage::data).orElse(null))
                .map(small -> new StoredImage(small.data(), small.contentType(), updatedAt))
                .or(() -> original.get().map(i -> new StoredImage(i.data(), i.contentType(), i.updatedAt(), false)));
    }

    private League requireLeagueAdmin(Long groupId, String email) {
        return LeagueAdmins.require(leagueRepository, groupId, email,
                "Solo el administrador de la liga puede cambiar su imagen.");
    }

    // Perfil

    @Transactional
    public UserAccount saveAvatar(String email, byte[] raw) {
        UserAccount user = requireUser(email);
        ImageProcessor.ProcessedImage image = ImageProcessor.process(raw);
        Instant now = Instant.now();

        UserAvatar avatar = userAvatarRepository.findById(user.getId())
                .orElseGet(() -> UserAvatar.builder().userId(user.getId()).build());
        avatar.setContentType(image.contentType());
        avatar.setData(image.data());
        avatar.setSizeBytes(image.data().length);
        avatar.setUpdatedAt(now);
        userAvatarRepository.save(avatar);
        user.setAvatarUpdatedAt(now);
        user.setAvatarKey(ImageKeys.newKey());
        return userAccountRepository.save(user);
    }

    @Transactional
    public UserAccount deleteAvatar(String email) {
        UserAccount user = requireUser(email);
        if (userAvatarRepository.existsById(user.getId())) {
            userAvatarRepository.deleteById(user.getId());
        }
        user.setAvatarUpdatedAt(null);
        user.setAvatarKey(null);
        return userAccountRepository.save(user);
    }

    @Transactional(readOnly = true)
    public Optional<StoredImage> getAvatar(Long userId, String key) {
        boolean keyOk = userAccountRepository.findById(userId)
                .map(u -> u.getAvatarUpdatedAt() != null && ImageKeys.matches(u.getAvatarKey(), key))
                .orElse(false);
        if (!keyOk) return Optional.empty();
        return userAvatarRepository.findById(userId)
                .map(a -> new StoredImage(a.getData(), a.getContentType(), a.getUpdatedAt()));
    }

    /** La foto de perfil reducida a ese lado; con un lado no admitido, la original. */
    public Optional<StoredImage> getAvatar(Long userId, String key, Integer side) {
        if (!Thumbnails.supports(side)) return getAvatar(userId, key);
        UserAccount user = userAccountRepository.findById(userId).orElse(null);
        if (user == null || user.getAvatarUpdatedAt() == null || !ImageKeys.matches(user.getAvatarKey(), key)) {
            return Optional.empty();
        }
        return reduced("usuario-" + userId, key, side, user.getAvatarUpdatedAt(), () -> userAvatarRepository.findById(userId)
                .map(a -> new StoredImage(a.getData(), a.getContentType(), a.getUpdatedAt())));
    }

    /**
     * Cambia únicamente el nombre público (participantName) del usuario autenticado.
     * Los datos de identidad de Google (email y nombre) y la vinculación de la cuenta no se modifican.
     */
    @Transactional
    @org.springframework.cache.annotation.CacheEvict(
            value = {"leaderboard", "userGroups", "groupById", "groupByCode"}, allEntries = true)
    public UserAccount updateParticipantName(String email, String rawName) {
        UserAccount user = requireUser(email);
        String name = normalizeParticipantName(rawName);

        if (name.equals(user.getParticipantName())) {
            return user;
        }
        if (userAccountRepository.existsByParticipantNameIgnoreCaseAndIdNot(name, user.getId())) {
            throw BusinessException.conflict("Ese nombre ya está en uso. Elige otro.");
        }
        String oldName = user.getParticipantName();
        user.setParticipantName(name);
        UserAccount saved = userAccountRepository.save(user);
        scoreboardRoster.memberRenamed(saved, oldName);
        return saved;
    }

    /** Normaliza y valida el nombre público. Lanza BusinessException si no es válido. */
    static String normalizeParticipantName(String rawName) {
        if (rawName == null) {
            throw BusinessException.badRequest("El nombre es obligatorio.");
        }
        String name = Normalizer.normalize(rawName, Normalizer.Form.NFC).trim().replaceAll("\\s+", " ");
        if (name.length() < NAME_MIN || name.length() > NAME_MAX) {
            throw BusinessException.badRequest(
                    "El nombre debe tener entre " + NAME_MIN + " y " + NAME_MAX + " caracteres.");
        }
        if (!NAME_PATTERN.matcher(name).matches()) {
            throw BusinessException.badRequest(
                    "El nombre solo puede contener letras, números, espacios y los símbolos . _ ' -");
        }
        // "Admin" está reservado: es el nombre de la cuenta interna del sistema.
        if (name.toLowerCase(Locale.ROOT).equals("admin")) {
            throw BusinessException.badRequest("Ese nombre no está disponible.");
        }
        return name;
    }

    private UserAccount requireUser(String email) {
        if (email == null || email.isBlank()) {
            throw BusinessException.forbidden("No autorizado");
        }
        return userAccountRepository.findByGoogleEmail(email)
                .orElseThrow(() -> BusinessException.notFound("Usuario no encontrado"));
    }
}
