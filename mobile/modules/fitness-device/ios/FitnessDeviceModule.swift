import ExpoModulesCore
import HealthKit

public class FitnessDeviceModule: Module {
    private let store = HKHealthStore()

    private func readSteps(_ type: HKQuantityType, daysAgo: Int, promise: Promise) {
        let calendar = Calendar.current
        let now = Date()
        guard (0...6).contains(daysAgo),
            let start = calendar.date(byAdding: .day, value: -daysAgo, to: calendar.startOfDay(for: now)),
            let nextDay = calendar.date(byAdding: .day, value: 1, to: start) else {
            promise.reject("DATE", "HealthKit")
            return
        }
        let filter = HKQuery.predicateForSamples(withStart: start, end: min(nextDay, now), options: .strictStartDate)
        let query = HKStatisticsQuery(quantityType: type, quantitySamplePredicate: filter, options: .cumulativeSum) { _, stats, _ in
            if let total = stats?.sumQuantity()?.doubleValue(for: .count()) {
                promise.resolve(Int(total))
            } else {
                promise.resolve(nil)
            }
        }
        store.execute(query)
    }

    public func definition() -> ModuleDefinition {
        Name("FitnessDevice")

        AsyncFunction("pastSteps") { (daysAgo: Int, promise: Promise) in
            guard HKHealthStore.isHealthDataAvailable(),
                let type = HKQuantityType.quantityType(forIdentifier: .stepCount) else {
                promise.reject("UNAVAILABLE", "HealthKit")
                return
            }
            self.readSteps(type, daysAgo: daysAgo, promise: promise)
        }

        AsyncFunction("steps") { (request: Bool, promise: Promise) in
            guard HKHealthStore.isHealthDataAvailable(),
                let type = HKQuantityType.quantityType(forIdentifier: .stepCount) else {
                promise.reject("UNAVAILABLE", "HealthKit")
                return
            }
            let store = self.store
            let read = {
                self.readSteps(type, daysAgo: 0, promise: promise)
            }
            if request {
                store.requestAuthorization(toShare: [], read: [type]) { ok, _ in
                    if ok {
                        read()
                    } else {
                        promise.reject("DENIED", "HealthKit")
                    }
                }
            } else {
                read()
            }
        }
    }
}
