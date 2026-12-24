import ExpoModulesCore
import HealthKit

public class FitnessDeviceModule: Module {
    private let store = HKHealthStore()

    public func definition() -> ModuleDefinition {
        Name("FitnessDevice")

        AsyncFunction("steps") { (request: Bool, promise: Promise) in
            guard HKHealthStore.isHealthDataAvailable(),
                let type = HKQuantityType.quantityType(forIdentifier: .stepCount) else {
                promise.reject("UNAVAILABLE", "HealthKit")
                return
            }
            let store = self.store
            let read = {
                let now = Date()
                let start = Calendar.current.startOfDay(for: now)
                let filter = HKQuery.predicateForSamples(withStart: start, end: now, options: .strictStartDate)
                let query = HKStatisticsQuery(quantityType: type, quantitySamplePredicate: filter, options: .cumulativeSum) { _, stats, _ in
                    if let total = stats?.sumQuantity()?.doubleValue(for: .count()) {
                        promise.resolve(Int(total))
                    } else {
                        promise.resolve(nil)
                    }
                }
                store.execute(query)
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
