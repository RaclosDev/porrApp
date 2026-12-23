package app.porrapp.repository;

import app.porrapp.model.Match;

/** Puntos que ha dado un pronóstico: de qué porra, en qué partido y cuántos. */
public record ScoredPick(Long predictionId, Match match, Integer points) {
}
