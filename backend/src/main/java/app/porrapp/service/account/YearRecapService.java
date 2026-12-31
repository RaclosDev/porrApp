package app.porrapp.service.account;

import app.porrapp.dto.YearRecapDTO;
import app.porrapp.dto.YearRecapDTO.AdminRow;
import app.porrapp.dto.YearRecapDTO.Card;
import app.porrapp.dto.YearRecapDTO.Event;
import app.porrapp.dto.YearRecapDTO.Person;
import app.porrapp.dto.YearRecapDTO.Row;
import app.porrapp.model.League;
import app.porrapp.model.UserAccount;
import app.porrapp.model.YearRecap;
import app.porrapp.repository.LeagueRepository;
import app.porrapp.repository.UserAccountRepository;
import app.porrapp.repository.YearRecapRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.TreeSet;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/** El resumen del año: se abre con el enlace personal, sin sesión, y se apunta quién lo ha visto. */
@Service
@RequiredArgsConstructor
public class YearRecapService {

    private final YearRecapRepository recaps;
    private final UserAccountRepository users;
    private final LeagueRepository leagues;

    @Transactional(readOnly = true)
    public YearRecapDTO open(String token) {
        YearRecap recap = recaps.findByToken(token).orElseThrow(YearRecapService::notFound);
        TreeSet<Long> ids = recap.getCards().stream().flatMap(YearRecapService::faces)
                .collect(Collectors.toCollection(TreeSet::new));
        ids.add(recap.getUser().getId());
        Map<Long, Person> people = users.findAllById(ids).stream().collect(Collectors.toMap(UserAccount::getId,
                user -> new Person(user.getParticipantName(), user.getAvatarUrl())));
        // La foto de cada liga, la de ahora; sin foto no sale nada.
        List<Long> leagueIds = recap.getCards().stream().map(Card::league).filter(Objects::nonNull).distinct().toList();
        Map<Long, String> photos = leagues.findAllById(leagueIds).stream().filter(l -> l.getImageUrl() != null)
                .collect(Collectors.toMap(League::getId, League::getImageUrl));
        return new YearRecapDTO(recap.getYear(), recap.getUser().getId(), recap.getUser().getParticipantName(),
                people, photos, recap.getCards());
    }

    /** Personas cuya foto sale en una tarjeta, arriba o en una fila. */
    private static Stream<Long> faces(Card card) {
        Stream<Long> top = card.faces() == null ? Stream.empty() : card.faces().stream();
        Stream<Long> rows = card.rows() == null ? Stream.empty()
                : card.rows().stream().map(Row::face).filter(Objects::nonNull);
        return Stream.concat(top, rows);
    }

    /** Apunta la visita. Terminar o compartir dos veces deja la primera hora. */
    @Transactional
    public void record(String token, Event event) {
        Instant now = Instant.now();
        int changed = switch (event) {
            case OPENED -> recaps.markOpened(token, now);
            case FINISHED -> recaps.markFinished(token, now);
            case SHARED -> recaps.markShared(token, now);
        };
        if (changed == 0 && event == Event.OPENED) throw notFound();
    }

    @Transactional(readOnly = true)
    public List<AdminRow> adminList() {
        return recaps.findAllWithUser().stream().map(r -> new AdminRow(r.getUser().getId(),
                r.getUser().getParticipantName(), r.getYear(), r.getToken(), r.getSentAt(), r.getFirstOpenedAt(),
                r.getLastOpenedAt(), r.getOpenCount(), r.getFinishedAt(), r.getSharedAt())).toList();
    }

    private static ResponseStatusException notFound() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "Este resumen ya no está disponible");
    }
}
