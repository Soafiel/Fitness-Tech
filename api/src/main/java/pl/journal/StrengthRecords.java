package pl.journal;

import java.util.ArrayDeque;
import java.util.Comparator;
import java.util.List;
import java.util.TreeMap;
import java.util.stream.Collectors;

import pl.journal.TrainingController.Entry;

final class StrengthRecords {
    enum Method {
        Epley, Brzycki, Lombardi;

        double estimate(Entry entry) {
            int reps = entry.effective();
            if (reps == 1) {
                return entry.kg();
            }
            return switch (this) {
                case Epley -> entry.kg() * (1 + reps / 30.0);
                case Brzycki -> entry.kg() * 36 / (37 - reps);
                case Lombardi -> entry.kg() * Math.pow(reps, 0.1);
            };
        }
    }

    record Best(String exercise, double kg, Double estimatedMax, Double testedMax, Method method) {
    }

    private record Pair(Entry series, double actual) {
        double error(Method method) {
            return Math.abs(method.estimate(series) - actual) / actual;
        }
    }

    private static Method calibrate(List<Entry> history) {
        var sessions = history.stream().collect(Collectors.groupingBy(Entry::day, TreeMap::new, Collectors.toList()));
        var pairs = new ArrayDeque<Pair>();
        Entry candidate = null;
        for (var session : sessions.entrySet()) {
            var entries = session.getValue();
            candidate = entries.stream().filter(item -> item.reps() >= 2 && item.effective() <= 12)
                    .max(Comparator.comparingDouble(Entry::kg).thenComparingInt(Entry::effective)).orElse(candidate);
            var actual = entries.stream().filter(Entry::testedMax).mapToDouble(Entry::kg).max();
            if (actual.isPresent()) {
                if (candidate != null && !candidate.day().isBefore(session.getKey().minusDays(7))) {
                    pairs.addLast(new Pair(candidate, actual.getAsDouble()));
                    if (pairs.size() > 12) {
                        pairs.removeFirst();
                    }
                }
                candidate = null;
            }
        }
        Method best = Method.Epley;
        double minimum = Double.POSITIVE_INFINITY;
        for (Method method : Method.values()) {
            double error = pairs.stream().mapToDouble(pair -> pair.error(method)).sum();
            if (error < minimum) {
                best = method;
                minimum = error;
            }
        }
        return best;
    }

    static Best summarize(List<Entry> entries) {
        var history = entries.subList(Math.max(0, entries.size() - 5000), entries.size());
        var method = calibrate(history);
        double kg = entries.stream().mapToDouble(Entry::kg).max().orElseThrow();
        Double tested = entries.stream().filter(Entry::testedMax).map(Entry::kg).max(Double::compare).orElse(null);
        Double estimate = history.stream().filter(item -> item.effective() <= 12)
                .map(method::estimate).max(Double::compare).orElse(null);
        return new Best(entries.getFirst().exercise(), kg, estimate, tested, method);
    }
}
