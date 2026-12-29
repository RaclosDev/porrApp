package app.porrapp.dto;

import java.util.List;

/**
 * Lo que se lleva por delante borrar la cuenta, además de los datos propios.
 *
 * @param leagues nombres de las ligas que se borran con ella: las que administra sin nadie más con cuenta
 */
public record AccountDeletionPreview(List<String> leagues) {
}
