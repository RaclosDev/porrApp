package app.porrapp.service.league;

import app.porrapp.dto.KickedMemberDTO;
import app.porrapp.dto.LeagueMemberDTO;
import app.porrapp.exception.BusinessException;
import app.porrapp.model.League;
import app.porrapp.model.LeagueBan;
import app.porrapp.model.Membership;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.LeagueBanRepository;
import app.porrapp.repository.LeagueRepository;
import app.porrapp.repository.MembershipRepository;
import app.porrapp.repository.PredictionRepository;
import app.porrapp.repository.UserAccountRepository;
import app.porrapp.service.prediction.SurvivorLeavers;
import lombok.RequiredArgsConstructor;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.function.Function;
import java.util.stream.Collectors;

/** Miembros de una liga: alta, baja, expulsión, pagos y cambio de administrador. */
@Service
@RequiredArgsConstructor
public class LeagueMembershipService {

    private final LeagueRepository leagueRepository;
    private final UserAccountRepository userAccountRepository;
    private final MembershipRepository membershipRepository;
    private final PredictionRepository predictionRepository;
    private final ApplicationEventPublisher eventPublisher;
    private final LeaguePaymentService paymentService;
    private final ScoreboardRoster scoreboardRoster;
    private final LeaguePrizesService prizesService;
    private final SurvivorLeavers survivorLeavers;
    private final LeagueBanRepository banRepository;

    /** Miembros que admite una liga de predicciones por defecto; la mayor de producción tiene 21. */
    static final int DEFAULT_MAX_MEMBERS = 200;

    /** Tope de miembros de una liga de predicciones ({@code app.league.max-members}). No afecta a quien ya es miembro. */
    @org.springframework.beans.factory.annotation.Value("${app.league.max-members:" + DEFAULT_MAX_MEMBERS + "}")
    private int maxMembers = DEFAULT_MAX_MEMBERS;

    @Transactional
    // Las altas siempre son de miembros ordinarios y no cambian los permisos de la liga.
    @org.springframework.cache.annotation.Caching(evict = {
            @org.springframework.cache.annotation.CacheEvict(value = "leaderboard", key = "#groupId"),
            @org.springframework.cache.annotation.CacheEvict(value = "userGroups", key = "#email")})
    public void join(Long groupId, String email) {
        UserAccount user = userAccountRepository.findByGoogleEmail(email).orElse(null);
        if (user == null) return;
        
        // Las altas van de una en una: dos a la vez no rebasan el tope, y repetir la propia no falla.
        League group = leagueRepository.findWithLockById(groupId).orElse(null);
        if (group == null) return;

        Membership.MembershipId memId = new Membership.MembershipId(user.getId(), group.getId());
        if (!membershipRepository.existsById(memId)) {
            if (banRepository.existsById(new LeagueBan.Key(group.getId(), user.getId()))) {
                throw BusinessException.forbidden("Te expulsaron de esta liga. Pide a quien la administra que te deje volver.");
            }
            // Sin tope, la clasificación, los miembros y las estadísticas crecen sin límite con la liga. Volver a
            // unirse a una liga de la que ya se es miembro no cuenta, ni se echa a nadie de una que ya lo rebasa.
            if (group.isPool() && membershipRepository.countByLeagueId(group.getId()) >= maxMembers) {
                throw BusinessException.conflict("La liga está completa: admite " + maxMembers + " jugadores");
            }
            membershipRepository.save(Membership.builder()
                    .id(memId)
                    .user(user)
                    .league(group)
                    .role("MEMBER")
                    .build());
            if (group.isScoreboard() || group.isPoker()) scoreboardRoster.memberJoined(group, user);
            // Se avisa a los demás miembros tras confirmar el alta (MemberJoinedNotifier).
            eventPublisher.publishEvent(new MemberJoinedLeagueEvent(group.getId(), user.getId()));
        }
    }

    @Transactional
    // Una baja también puede retirar permisos de administración u organización.
    @org.springframework.cache.annotation.Caching(evict = {
            @org.springframework.cache.annotation.CacheEvict(value = "leaderboard", key = "#groupId"),
            @org.springframework.cache.annotation.CacheEvict(value = "userGroups", allEntries = true),
            @org.springframework.cache.annotation.CacheEvict(value = "groupById", key = "#groupId"),
            @org.springframework.cache.annotation.CacheEvict(value = "groupByCode", allEntries = true)})
    public void leave(Long groupId, String email) {
        // Bloqueada, como al ceder: si se la están cediendo a quien sale, la liga no se queda sin dueño dentro.
        League group = leagueRepository.findWithLockById(groupId)
            .orElseThrow(() -> BusinessException.notFound("Liga no encontrada"));

        if (group.getAdminUser().getGoogleEmail().equalsIgnoreCase(email)) {
            throw BusinessException.badRequest("El creador de la liga no puede abandonarla.");
        }

        UserAccount user = userAccountRepository.findByGoogleEmail(email).orElse(null);
        if (user != null) {
            prizesService.rememberLeaver(groupId, user.getId());
            survivorLeavers.remember(groupId, user.getId());
            predictionRepository.deleteByUserIdAndLeagueId(user.getId(), groupId);
            scoreboardRoster.memberLeft(group, user.getId());

            Membership.MembershipId memId = new Membership.MembershipId(user.getId(), groupId);
            if (membershipRepository.existsById(memId)) {
                membershipRepository.deleteById(memId);
            }
        }
    }

    /**
     * Obtiene los miembros de una liga con su rol y estado de pago.
     */
    @Transactional(readOnly = true)
    public List<LeagueMemberDTO> members(Long groupId, String email) {
        League group = leagueRepository.findById(groupId)
                .orElseThrow(() -> BusinessException.notFound("Liga no encontrada"));

        boolean isPublic = group.isPublicLeague();
        boolean callerIsAdmin = false;

        if (email != null && !email.isBlank()) {
            boolean isLeagueAdmin = group.isAdmin(email);
            callerIsAdmin = isLeagueAdmin;
            if (!callerIsAdmin && !isPublic) {
                UserAccount caller = userAccountRepository.findByGoogleEmail(email).orElse(null);
                if (caller == null || !membershipRepository.existsById(new Membership.MembershipId(caller.getId(), groupId))) {
                    throw BusinessException.forbidden("No perteneces a esta liga privada.");
                }
            }
        } else if (!isPublic) {
            throw BusinessException.forbidden("No autenticado para consultar miembros de una liga privada.");
        }

        List<Membership> memberships = membershipRepository.findByLeagueId(groupId);
        List<LeagueMemberDTO> list = new ArrayList<>();

        for (Membership m : memberships) {
            UserAccount u = m.getUser();
            if (u == null) continue;
            boolean isAdmin = "ADMIN".equalsIgnoreCase(m.getRole())
                    || (group.getAdminUser() != null && group.getAdminUser().getId().equals(u.getId()));

            // Nunca se envía el email de nadie; una liga pública, sin cuota o con saldo no muestra pagos.
            String paymentStatus = !PaymentRule.charges(group) ? null
                    : m.getPaymentStatus() != null ? m.getPaymentStatus() : "PENDING";

            list.add(LeagueMemberDTO.builder()
                    .userId(u.getId())
                    .participantName(u.getParticipantName())
                    .role(isAdmin ? "ADMIN" : m.getRole())
                    .creator(u.getId().equals(group.getAdminUserId()))
                    .paymentStatus(paymentStatus)
                    .joinedAt(m.getJoinedAt())
                    .unpaidSince(paymentStatus == null ? null : m.getUnpaidSince())
                    .paidSince(paymentStatus == null || m.getUnpaidSince() == null ? null : m.getPaidSince())
                    .unpaidBefore(paymentStatus == null || m.getUnpaidSince() == null ? null : m.getUnpaidBefore())
                    .admin(isAdmin)
                    .avatarUrl(u.getAvatarUrl())
                    .build());
        }

        list.sort((a, b) -> {
            if (a.isAdmin() != b.isAdmin()) return a.isAdmin() ? -1 : 1;
            return a.getParticipantName().compareToIgnoreCase(b.getParticipantName());
        });

        return list;
    }

    /**
     * Cambia el estado de pago de un miembro en la liga y sincroniza su pronóstico.
     */
    @Transactional
    @org.springframework.cache.annotation.CacheEvict(value = "leaderboard", key = "#groupId")
    public void setPayment(Long groupId, Long targetUserId, String email, String status) {
        // Bloqueada, como al expulsar: los dos tocan la membresía y la porra, y en distinto orden.
        LeagueAdmins.requireLocked(leagueRepository, groupId, email);

        UserAccount admin = userAccountRepository.findByGoogleEmail(email)
                .orElseThrow(() -> BusinessException.notFound("Usuario no encontrado"));
        paymentService.setPayment(groupId, targetUserId, status, admin);
    }

    /**
     * Expulsa a un participante de la liga eliminando sus pronósticos y membresía. No puede volver a entrar hasta que
     * quien administra lo deje.
     */
    @Transactional
    // La lista de ligas del expulsado se indexa por su email, que no llega aquí; las expulsiones son raras.
    @org.springframework.cache.annotation.Caching(evict = {
            @org.springframework.cache.annotation.CacheEvict(value = "leaderboard", key = "#groupId"),
            @org.springframework.cache.annotation.CacheEvict(value = "userGroups", allEntries = true),
            @org.springframework.cache.annotation.CacheEvict(value = "groupById", key = "#groupId"),
            @org.springframework.cache.annotation.CacheEvict(value = "groupByCode", allEntries = true)})
    public void kick(Long groupId, Long targetUserId, String email) {
        League group = LeagueAdmins.requireLocked(leagueRepository, groupId, email);

        if (group.getAdminUser() != null && group.getAdminUser().getId().equals(targetUserId)) {
            throw BusinessException.badRequest("No puedes expulsar al administrador creador de la liga.");
        }

        Membership target = membershipRepository.findById(new Membership.MembershipId(targetUserId, groupId))
                .orElseThrow(() -> BusinessException.notFound("Miembro no encontrado"));
        if (!group.isCreator(email) && !"MEMBER".equals(target.getRole())) {
            throw BusinessException.forbidden("Solo el creador puede expulsar a un administrador u organizador.");
        }
        prizesService.rememberLeaver(groupId, targetUserId);
        survivorLeavers.remember(groupId, targetUserId);
        predictionRepository.deleteByUserIdAndLeagueId(targetUserId, groupId);
        scoreboardRoster.memberLeft(group, targetUserId);

        Membership.MembershipId memId = new Membership.MembershipId(targetUserId, groupId);
        membershipRepository.deleteById(memId);

        // El código no cambia, para que siga valiendo el QR que ya se haya repartido: se cierra el paso a la persona.
        banRepository.save(new LeagueBan(new LeagueBan.Key(groupId, targetUserId), Instant.now()));
    }

    /** Los expulsados de la liga, del último al primero. Solo para quien la administra. */
    @Transactional(readOnly = true)
    public List<KickedMemberDTO> kicked(Long groupId, String email) {
        LeagueAdmins.require(leagueRepository, groupId, email);
        List<Long> ids = banRepository.findByIdLeagueIdOrderByBannedAtDesc(groupId).stream()
                .map(ban -> ban.getId().userId()).toList();
        Map<Long, UserAccount> users = userAccountRepository.findAllById(ids).stream()
                .collect(Collectors.toMap(UserAccount::getId, Function.identity()));
        return ids.stream().map(users::get).filter(Objects::nonNull)
                .map(user -> new KickedMemberDTO(user.getId(), user.getParticipantName(), user.getAvatarUrl()))
                .toList();
    }

    /** Deja que un expulsado vuelva a entrar con el código; repetirlo no falla. */
    @Transactional
    public void allowBack(Long groupId, Long targetUserId, String email) {
        LeagueAdmins.requireLocked(leagueRepository, groupId, email);
        banRepository.deleteById(new LeagueBan.Key(groupId, targetUserId));
    }

    /**
     * Cede la propiedad de la liga a otro miembro. El titular anterior sigue como miembro.
     */
    @Transactional
    @org.springframework.cache.annotation.CacheEvict(value = {"userGroups", "groupById", "groupByCode", "leaderboard"}, allEntries = true)
    public void transferAdmin(Long groupId, Long targetUserId, String email) {
        League group = leagueRepository.findWithLockById(groupId)
                .orElseThrow(() -> BusinessException.notFound("Liga no encontrada"));
        if (!group.isCreator(email)) {
            throw BusinessException.forbidden("Solo el creador puede ceder la liga.");
        }
        UserAccount currentAdmin = group.getAdminUser();
        if (currentAdmin.getId().equals(targetUserId)) {
            throw BusinessException.badRequest("Ya administras esta liga.");
        }

        Membership target = membershipRepository.findById(new Membership.MembershipId(targetUserId, groupId))
                .orElseThrow(() -> BusinessException.badRequest("Solo puedes ceder la liga a uno de sus miembros."));
        target.setRole("ADMIN");
        membershipRepository.findById(new Membership.MembershipId(currentAdmin.getId(), groupId))
                .ifPresent(m -> m.setRole("MEMBER"));
        group.setAdminUser(target.getUser());
        eventPublisher.publishEvent(new LeagueTransferredEvent(groupId, targetUserId));
    }

    @Transactional
    @org.springframework.cache.annotation.CacheEvict(value = {"userGroups", "groupById", "groupByCode", "leaderboard"}, allEntries = true)
    public void setRole(Long groupId, Long targetUserId, String email, String role) {
        League group = leagueRepository.findWithLockById(groupId)
                .orElseThrow(() -> BusinessException.notFound("Liga no encontrada"));
        if (!group.isCreator(email)) {
            throw BusinessException.forbidden("Solo el creador puede asignar o retirar permisos.");
        }
        if (role == null || !java.util.Set.of("ADMIN", "MEMBER", "ORGANIZER").contains(role)) {
            throw BusinessException.badRequest("Rol no válido.");
        }
        if (targetUserId.equals(group.getAdminUserId())) {
            throw BusinessException.badRequest("El creador conserva siempre la administración.");
        }
        if ("ORGANIZER".equals(role) && !group.isPoker() && !group.isTournament()) {
            throw BusinessException.badRequest("Los organizadores solo se asignan en ligas de póker o torneos.");
        }
        Membership target = membershipRepository.findById(new Membership.MembershipId(targetUserId, groupId))
                .orElseThrow(() -> BusinessException.badRequest("El usuario debe unirse antes a la liga."));
        boolean grantedAdmin = "ADMIN".equals(role) && !"ADMIN".equals(target.getRole());
        target.setRole(role);
        if (grantedAdmin) {
            eventPublisher.publishEvent(new LeagueAdminGrantedEvent(groupId, targetUserId));
        }
    }
}
