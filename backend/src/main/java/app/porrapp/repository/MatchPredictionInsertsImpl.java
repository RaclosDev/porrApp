package app.porrapp.repository;

import app.porrapp.model.MatchPrediction;
import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;
import jakarta.persistence.Query;

import java.util.ArrayList;
import java.util.Collection;
import java.util.List;

class MatchPredictionInsertsImpl implements MatchPredictionInserts {

    /** Filas por sentencia: 19 parámetros cada una, muy por debajo del límite de 32.767 del driver. */
    private static final int ROWS_PER_STATEMENT = 200;

    static final String[][] COLUMNS = {
            {"prediction_id", "bigint"}, {"match_id", "bigint"}, {"home_score", "integer"},
            {"away_score", "integer"}, {"prediction_sign", "varchar"}, {"predicted_method", "varchar"},
            {"predicted_round", "integer"}, {"points_awarded", "integer"}, {"race_first_driver_id", "bigint"},
            {"race_second_driver_id", "bigint"}, {"race_third_driver_id", "bigint"},
            {"race_pole_driver_id", "bigint"}, {"race_fastest_lap_driver_id", "bigint"},
            {"is_exact_score", "boolean"}, {"is_correct_sign", "boolean"}, {"scoring_details", "varchar"},
            {"created_at", "timestamptz"}, {"updated_at", "timestamptz"},
            {"chosen_at", "timestamptz"}};

    @PersistenceContext
    private EntityManager entityManager;

    @Override
    public void insertAll(Collection<MatchPrediction> predictions) {
        List<MatchPrediction> rows = new ArrayList<>(predictions);
        for (int from = 0; from < rows.size(); from += ROWS_PER_STATEMENT) {
            insert(rows.subList(from, Math.min(rows.size(), from + ROWS_PER_STATEMENT)));
        }
    }

    private void insert(List<MatchPrediction> rows) {
        StringBuilder sql = new StringBuilder("INSERT INTO pronosticos_partido (");
        for (int c = 0; c < COLUMNS.length; c++) {
            sql.append(c == 0 ? "" : ", ").append(COLUMNS[c][0]);
        }
        sql.append(") VALUES ");
        int position = 1;
        for (int r = 0; r < rows.size(); r++) {
            sql.append(r == 0 ? "(" : ", (");
            for (int c = 0; c < COLUMNS.length; c++) {
                // El tipo explícito: PostgreSQL no deduce el de un parámetro null.
                sql.append(c == 0 ? "" : ", ").append("CAST(?").append(position++).append(" AS ")
                        .append(COLUMNS[c][1]).append(')');
            }
            sql.append(')');
        }
        Query query = entityManager.createNativeQuery(sql.toString());
        int index = 1;
        for (MatchPrediction row : rows) {
            for (Object value : values(row)) {
                query.setParameter(index++, value);
            }
        }
        query.executeUpdate();
    }

    private static Object[] values(MatchPrediction p) {
        return new Object[]{
                p.getPrediction().getId(), p.getMatch().getId(), p.getHomeScore(), p.getAwayScore(),
                p.getPredictionSign(), p.getPredictedMethod(), p.getPredictedRound(), p.getPointsAwarded(),
                p.getRaceFirstDriverId(), p.getRaceSecondDriverId(), p.getRaceThirdDriverId(),
                p.getRacePoleDriverId(), p.getRaceFastestLapDriverId(), p.getIsExactScore(), p.getIsCorrectSign(),
                p.getScoringDetails(), p.getCreatedAt(), p.getUpdatedAt(), p.getChosenAt()};
    }
}
