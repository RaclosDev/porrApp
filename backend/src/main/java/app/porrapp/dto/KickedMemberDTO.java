package app.porrapp.dto;

/** Alguien expulsado de la liga, para que quien administra pueda dejarlo volver. */
public record KickedMemberDTO(Long userId, String participantName, String avatarUrl) {
}
