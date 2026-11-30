import Foundation
import Darwin
import IOKit
import IOKit.ps
import CoreGraphics

/// 硬件与端口拓扑 (device-hardware.js): pure read-only hardware diagnostics for this Mac, asked on demand while the
/// person inspects this Mac's record or a port card. Uses public sysctl / CoreGraphics / IOKit registry properties and
/// runtime-resolved IOAVService EDID reads when available; asks for no permissions and keeps nothing on disk.
enum DeviceHardware {
    private static let cpuLock = NSLock()
    private static var prevCpuTicks: [UInt32] = []

    // MARK: - Helpers

    private static func intValue(_ any: Any?) -> Int? {
        if let n = any as? NSNumber { return n.intValue }
        if let i = any as? Int { return i }
        return nil
    }

    private static func uint64Value(_ any: Any?) -> UInt64? {
        if let n = any as? NSNumber { return n.uint64Value }
        if let u = any as? UInt64 { return u }
        if let i = any as? Int, i >= 0 { return UInt64(i) }
        return nil
    }

    private static func signedInt64(_ any: Any?) -> Int64? {
        if let n = any as? NSNumber { return n.int64Value }
        if let u = any as? UInt64 { return Int64(bitPattern: u) }
        if let i = any as? Int { return Int64(i) }
        return nil
    }

    private static func doubleValue(_ any: Any?) -> Double? {
        if let n = any as? NSNumber { return n.doubleValue }
        if let d = any as? Double { return d }
        if let i = any as? Int { return Double(i) }
        return nil
    }

    private static func properties(of entry: io_registry_entry_t) -> [String: Any] {
        var props: Unmanaged<CFMutableDictionary>?
        guard IORegistryEntryCreateCFProperties(entry, &props, kCFAllocatorDefault, 0) == KERN_SUCCESS,
              let dict = props?.takeRetainedValue() as? [String: Any] else { return [:] }
        return dict
    }

    private static func children(of entry: io_registry_entry_t) -> [io_registry_entry_t] {
        var iter: io_iterator_t = 0
        guard IORegistryEntryGetChildIterator(entry, kIOServicePlane, &iter) == KERN_SUCCESS else { return [] }
        defer { IOObjectRelease(iter) }
        var list: [io_registry_entry_t] = []
        while case let child = IOIteratorNext(iter), child != 0 {
            list.append(child)
        }
        return list
    }

    private static func ioClassName(of entry: io_registry_entry_t) -> String {
        var name = [CChar](repeating: 0, count: 128)
        guard IOObjectGetClass(entry, &name) == KERN_SUCCESS else { return "" }
        return String(cString: name)
    }

    private static func hex4(_ value: Int) -> String {
        String(format: "0x%04x", value & 0xFFFF)
    }

    private static func leUInt32(_ data: Data) -> UInt32? {
        guard data.count >= 4 else { return nil }
        return UInt32(data[0])
            | (UInt32(data[1]) << 8)
            | (UInt32(data[2]) << 16)
            | (UInt32(data[3]) << 24)
    }

    // MARK: - USB-PD E-Marker VDO Parsing

    /// Decodes USB-PD cable VDOs (SOP' / E-Marker) into rated power, max speed, length hint, and vendor/product IDs.
    static func parseCableVDOs(_ vdos: [Data], activeFlag: Bool = false, opticalFlag: Bool = false, specRev: Int? = nil) -> [String: Any] {
        var out: [String: Any] = ["hasEMarker": true]
        if let specRev, specRev > 0 { out["specRev"] = specRev }
        let words = vdos.compactMap { leUInt32($0) }
        guard let vdo0 = words.first else {
            out["active"] = activeFlag
            out["optical"] = opticalFlag
            return out
        }

        let vid = Int(vdo0 & 0xFFFF)
        if vid != 0 { out["vendorId"] = hex4(vid) }
        let productType = Int((vdo0 >> 27) & 0x7)
        let isActiveType = activeFlag || productType == 4
        out["active"] = isActiveType
        out["optical"] = opticalFlag

        if words.count >= 3 {
            let pid = Int((words[2] >> 16) & 0xFFFF)
            if pid != 0 { out["productId"] = hex4(pid) }
        }

        if words.count >= 4 {
            let cableVdo = words[3]
            let currentCode = Int((cableVdo >> 5) & 0x3)
            let maxCurrentA: Int? = currentCode == 1 ? 3 : currentCode == 2 ? 5 : nil
            let vbusCode = Int((cableVdo >> 9) & 0x3)
            let maxVoltageV: Int = switch vbusCode {
            case 1: 30
            case 2: 40
            case 3: 50
            default: 20
            }
            if let maxCurrentA {
                out["maxCurrentA"] = maxCurrentA
                out["maxVoltageV"] = maxVoltageV
                // USB-PD standard ratings: 60 W (20V/3A), 100 W (20V/5A), 140/180/240 W EPR.
                out["maxPowerW"] = min(240, maxCurrentA * maxVoltageV)
            }
            let speedCode = Int(cableVdo & 0x7)
            let maxSpeed: String = switch speedCode {
            case 0: "USB 2.0"
            case 1: "USB 3.2 (5 Gbps)"
            case 2: "USB 3.2 (10 Gbps)"
            case 3: "USB4 (40 Gbps)"
            case 4: "USB4 (80 Gbps)"
            default: ""
            }
            if !maxSpeed.isEmpty { out["maxSpeed"] = maxSpeed }

            let latencyCode = Int((cableVdo >> 13) & 0xF)
            let lengthHint: String = switch latencyCode {
            case 1: "<1m"
            case 2: "~1m"
            case 3: "~2m"
            case 4: "~3m"
            case 5: "~4m"
            case 6: "~5m"
            default: ""
            }
            if !lengthHint.isEmpty { out["lengthHint"] = lengthHint }
        }

        return out
    }

    // MARK: - EDID Parsing (Base + CTA-861 + DisplayID 1.x / 2.0)

    /// Parses raw 128+ byte EDID (and CTA-861 / DisplayID extensions) to extract display identity and max supported timing.
    static func parseEDID(_ data: Data) -> [String: Any]? {
        let bytes = [UInt8](data)
        guard bytes.count >= 128,
              bytes[0] == 0x00, bytes[1] == 0xFF, bytes[2] == 0xFF, bytes[3] == 0xFF,
              bytes[4] == 0xFF, bytes[5] == 0xFF, bytes[6] == 0xFF, bytes[7] == 0x00 else {
            return nil
        }

        let mfgRaw = (UInt16(bytes[8]) << 8) | UInt16(bytes[9])
        let c1 = Character(UnicodeScalar(Int(((mfgRaw >> 10) & 0x1F) + 64)) ?? UnicodeScalar(63)!)
        let c2 = Character(UnicodeScalar(Int(((mfgRaw >> 5) & 0x1F) + 64)) ?? UnicodeScalar(63)!)
        let c3 = Character(UnicodeScalar(Int((mfgRaw & 0x1F) + 64)) ?? UnicodeScalar(63)!)
        let manufacturer = String([c1, c2, c3])
        let productId = Int(UInt16(bytes[10]) | (UInt16(bytes[11]) << 8))
        let serialNum = UInt32(bytes[12]) | (UInt32(bytes[13]) << 8) | (UInt32(bytes[14]) << 16) | (UInt32(bytes[15]) << 24)

        var monitorName = ""
        var monitorSerial = ""
        var maxVRateHz = 0
        var maxPixelClockMHz = 0.0
        var timings: [[String: Any]] = []

        func parseDTD(at off: Int) {
            guard off + 18 <= bytes.count else { return }
            let pclkRaw = UInt32(bytes[off]) | (UInt32(bytes[off + 1]) << 8)
            if pclkRaw == 0 {
                // Descriptor block (Monitor Name 0xFC, Serial 0xFF, Range Limits 0xFD)
                let tag = bytes[off + 3]
                if tag == 0xFC || tag == 0xFF {
                    let slice = bytes[(off + 5)..<(off + 18)]
                    let chars = slice.prefix(while: { $0 != 0x0A && $0 != 0x00 })
                    let text = String(bytes: chars, encoding: .ascii)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
                    if tag == 0xFC, !text.isEmpty { monitorName = text }
                    if tag == 0xFF, !text.isEmpty { monitorSerial = text }
                } else if tag == 0xFD {
                    let vMax = Int(bytes[off + 6])
                    if vMax > maxVRateHz { maxVRateHz = vMax }
                    let pclkLimit = Double(bytes[off + 9]) * 10.0
                    if pclkLimit > maxPixelClockMHz { maxPixelClockMHz = pclkLimit }
                }
                return
            }

            let hActive = Int(bytes[off + 2]) | (Int(bytes[off + 4] >> 4) << 8)
            let hBlank = Int(bytes[off + 3]) | (Int(bytes[off + 4] & 0xF) << 8)
            let vActive = Int(bytes[off + 5]) | (Int(bytes[off + 7] >> 4) << 8)
            let vBlank = Int(bytes[off + 6]) | (Int(bytes[off + 7] & 0xF) << 8)
            let hTotal = hActive + hBlank
            let vTotal = vActive + vBlank
            guard hActive > 0, vActive > 0, hTotal > 0, vTotal > 0 else { return }

            let pclkHz = Double(pclkRaw) * 10_000.0
            let hz = pclkHz / Double(hTotal * vTotal)
            let pclkMHz = pclkHz / 1_000_000.0
            if pclkMHz > maxPixelClockMHz { maxPixelClockMHz = pclkMHz }
            timings.append(["width": hActive, "height": vActive, "refreshHz": (hz * 10).rounded() / 10, "pixelClockMHz": (pclkMHz * 10).rounded() / 10])
        }

        // Base EDID 4 descriptor/timing blocks at 54, 72, 90, 108.
        for offset in [54, 72, 90, 108] {
            parseDTD(at: offset)
        }

        // Extension blocks (128 bytes each).
        var extOffset = 128
        while extOffset + 128 <= bytes.count {
            let tag = bytes[extOffset]
            if tag == 0x02 {
                // CTA-861 extension: DTDs begin at byte 2 offset.
                let dtdStart = Int(bytes[extOffset + 2])
                if dtdStart >= 4 && dtdStart <= 110 {
                    var pos = extOffset + dtdStart
                    while pos + 18 <= extOffset + 127 {
                        if bytes[pos] == 0 && bytes[pos + 1] == 0 { break }
                        parseDTD(at: pos)
                        pos += 18
                    }
                }
            } else if tag == 0x70 {
                // DisplayID 1.x / 2.0 extension block: payload length at extOffset + 2, data blocks start at extOffset + 5.
                let payloadLen = Int(bytes[extOffset + 2])
                let end = min(extOffset + 127, extOffset + 5 + payloadLen)
                var pos = extOffset + 5
                while pos + 3 <= end {
                    let subTag = bytes[pos]
                    let blockBytes = Int(bytes[pos + 2])
                    let bodyStart = pos + 3
                    let bodyEnd = bodyStart + blockBytes
                    guard bodyEnd <= end else { break }
                    // Type I (0x03) or Type VII (0x22) Detailed Timings: 20 bytes per descriptor.
                    if (subTag == 0x03 || subTag == 0x22) && blockBytes >= 20 {
                        var d = bodyStart
                        while d + 20 <= bodyEnd {
                            let pclkRaw = UInt32(bytes[d]) | (UInt32(bytes[d + 1]) << 8) | (UInt32(bytes[d + 2]) << 16)
                            let pclkHz = subTag == 0x03 ? Double(pclkRaw + 1) * 10_000.0 : Double(pclkRaw + 1) * 1_000.0
                            let hActive = (Int(bytes[d + 4]) | (Int(bytes[d + 5]) << 8)) + 1
                            let hBlank = (Int(bytes[d + 6]) | (Int(bytes[d + 7]) << 8)) + 1
                            let vActive = (Int(bytes[d + 12]) | (Int(bytes[d + 13]) << 8)) + 1
                            let vBlank = (Int(bytes[d + 14]) | (Int(bytes[d + 15]) << 8)) + 1
                            let hTotal = hActive + hBlank
                            let vTotal = vActive + vBlank
                            if hActive > 0, vActive > 0, hTotal > 0, vTotal > 0 {
                                let hz = pclkHz / Double(hTotal * vTotal)
                                let pclkMHz = pclkHz / 1_000_000.0
                                if pclkMHz > maxPixelClockMHz { maxPixelClockMHz = pclkMHz }
                                timings.append(["width": hActive, "height": vActive, "refreshHz": (hz * 10).rounded() / 10, "pixelClockMHz": (pclkMHz * 10).rounded() / 10])
                            }
                            d += 20
                        }
                    }
                    if blockBytes == 0 && subTag == 0 { break }
                    pos = bodyEnd
                }
            }
            extOffset += 128
        }

        let bestTiming = timings.max { lhs, rhs in
            let la = (lhs["width"] as? Int ?? 0) * (lhs["height"] as? Int ?? 0)
            let ra = (rhs["width"] as? Int ?? 0) * (rhs["height"] as? Int ?? 0)
            if la != ra { return la < ra }
            return (lhs["refreshHz"] as? Double ?? 0) < (rhs["refreshHz"] as? Double ?? 0)
        }

        var out: [String: Any] = [
            "manufacturer": manufacturer,
            "productId": productId,
            "manufacturerCode": Int(mfgRaw)
        ]
        if !monitorName.isEmpty { out["name"] = monitorName }
        if !monitorSerial.isEmpty { out["serial"] = monitorSerial }
        else if serialNum != 0 { out["serial"] = String(format: "%08X", serialNum) }
        if let best = bestTiming {
            out["maxWidth"] = best["width"]
            out["maxHeight"] = best["height"]
            out["maxRefreshHz"] = best["refreshHz"]
            out["maxTimingPixelClockMHz"] = best["pixelClockMHz"]
        }
        if maxVRateHz > 0 { out["maxVRateHz"] = maxVRateHz }
        if maxPixelClockMHz > 0 { out["maxPixelClockMHz"] = (maxPixelClockMHz * 10).rounded() / 10 }
        return out
    }

    private typealias IOAVServiceCreateWithServiceFn = @convention(c) (CFAllocator?, io_service_t) -> UnsafeMutableRawPointer?
    private typealias IOAVServiceCopyEDIDFn = @convention(c) (UnsafeMutableRawPointer, UnsafeMutablePointer<Unmanaged<CFData>?>) -> IOReturn

    private static let avFunctions: (createWithService: IOAVServiceCreateWithServiceFn?, copyEDID: IOAVServiceCopyEDIDFn?) = {
        guard let handle = dlopen("/System/Library/Frameworks/IOKit.framework/IOKit", RTLD_LAZY) else { return (nil, nil) }
        let createPtr = dlsym(handle, "IOAVServiceCreateWithService")
        let copyPtr = dlsym(handle, "IOAVServiceCopyEDID")
        let createFn = createPtr.map { unsafeBitCast($0, to: IOAVServiceCreateWithServiceFn.self) }
        let copyFn = copyPtr.map { unsafeBitCast($0, to: IOAVServiceCopyEDIDFn.self) }
        return (createFn, copyFn)
    }()

    /// Reads raw EDID blocks for external displays via runtime-resolved IOAVService on DCPAVServiceProxy, with IODisplayConnect fallback.
    private static func readExternalEDIDs() -> [[String: Any]] {
        var found: [[String: Any]] = []
        if let createWithService = avFunctions.createWithService, let copyEDID = avFunctions.copyEDID {
            var iter: io_iterator_t = 0
            if IOServiceGetMatchingServices(kIOMainPortDefault, IOServiceMatching("DCPAVServiceProxy"), &iter) == KERN_SUCCESS {
                defer { IOObjectRelease(iter) }
                while case let service = IOIteratorNext(iter), service != 0 {
                    defer { IOObjectRelease(service) }
                    let props = properties(of: service)
                    if (props["Location"] as? String) == "Embedded" { continue }
                    guard let rawRef = createWithService(kCFAllocatorDefault, service) else { continue }
                    let retained = Unmanaged<AnyObject>.fromOpaque(rawRef).takeRetainedValue()
                    let ptr = Unmanaged.passUnretained(retained).toOpaque()
                    var cfData: Unmanaged<CFData>?
                    if copyEDID(ptr, &cfData) == KERN_SUCCESS, let data = cfData?.takeRetainedValue() as Data?, let parsed = parseEDID(data) {
                        found.append(parsed)
                    }
                }
            }
        }
        if found.isEmpty {
            var iter: io_iterator_t = 0
            if IOServiceGetMatchingServices(kIOMainPortDefault, IOServiceMatching("IODisplayConnect"), &iter) == KERN_SUCCESS {
                defer { IOObjectRelease(iter) }
                while case let service = IOIteratorNext(iter), service != 0 {
                    defer { IOObjectRelease(service) }
                    let props = properties(of: service)
                    if let data = props["IODisplayEDID"] as? Data, let parsed = parseEDID(data) {
                        found.append(parsed)
                    }
                }
            }
        }
        return found
    }

    // MARK: - Power & Adapter Telemetry

    private static func readPower() -> (power: [String: Any], portOut: [Int: [String: Any]]) {
        var power: [String: Any] = [:]
        var portOut: [Int: [String: Any]] = [:]
        let service = IOServiceGetMatchingService(kIOMainPortDefault, IOServiceMatching("AppleSmartBattery"))
        guard service != 0 else { return (power, portOut) }
        defer { IOObjectRelease(service) }
        let props = properties(of: service)

        if let telemetry = props["PowerTelemetryData"] as? [String: Any] {
            if let inMw = doubleValue(telemetry["SystemPowerIn"]) {
                power["inputWatts"] = ((inMw / 1000.0) * 10).rounded() / 10
            }
            if let loadMw = doubleValue(telemetry["SystemLoad"]) {
                power["systemLoadWatts"] = ((loadMw / 1000.0) * 10).rounded() / 10
            }
            if let battMw = signedInt64(telemetry["BatteryPower"]) {
                power["batteryWatts"] = ((Double(battMw) / 1000.0) * 10).rounded() / 10
            }
            if let vMv = doubleValue(telemetry["SystemVoltageIn"]), vMv > 0 {
                power["voltageV"] = ((vMv / 1000.0) * 100).rounded() / 100
            }
            if let cMa = doubleValue(telemetry["SystemCurrentIn"]) {
                power["currentA"] = ((cMa / 1000.0) * 100).rounded() / 100
            }
        }

        if let adapter = props["AdapterDetails"] as? [String: Any] {
            var ad: [String: Any] = [:]
            if let name = adapter["Name"] as? String, !name.isEmpty { ad["name"] = name }
            if let mfg = adapter["Manufacturer"] as? String, !mfg.isEmpty { ad["manufacturer"] = mfg }
            if let watts = intValue(adapter["Watts"]), watts > 0 { ad["watts"] = watts }
            if let vMv = doubleValue(adapter["AdapterVoltage"]), vMv > 0 { ad["voltageV"] = ((vMv / 1000.0) * 10).rounded() / 10 }
            if let cMa = doubleValue(adapter["Current"]), cMa > 0 { ad["currentA"] = ((cMa / 1000.0) * 100).rounded() / 100 }
            if let serial = adapter["SerialString"] as? String, !serial.isEmpty { ad["serial"] = serial }
            if let menu = adapter["UsbHvcMenu"] as? [[String: Any]] {
                let options: [[String: Any]] = menu.compactMap { item in
                    guard let v = intValue(item["MaxVoltage"]), let c = intValue(item["MaxCurrent"]), v > 0, c > 0 else { return nil }
                    return [
                        "voltageV": ((Double(v) / 1000.0) * 10).rounded() / 10,
                        "currentA": ((Double(c) / 1000.0) * 100).rounded() / 100,
                        "watts": Int((Double(v) * Double(c) / 1_000_000.0).rounded())
                    ]
                }
                if !options.isEmpty { ad["pdOptions"] = options }
            }
            if !ad.isEmpty { power["adapter"] = ad }
        }

        if let rawTemp = doubleValue(props["Temperature"]), rawTemp > 0 {
            let c = rawTemp > 2000 ? rawTemp / 100.0 : rawTemp
            if c >= 5 && c <= 110 { power["temperatureC"] = Int(c.rounded()) }
        }

        if let list = props["PowerOutDetails"] as? [[String: Any]] {
            for item in list {
                guard let idx = intValue(item["PortIndex"]) else { continue }
                var entry: [String: Any] = ["role": "out"]
                if let mv = doubleValue(item["AdapterVoltage"]) ?? doubleValue(item["ConfiguredVoltage"]), mv > 0 {
                    entry["voltageV"] = ((mv / 1000.0) * 100).rounded() / 100
                }
                if let ma = doubleValue(item["Current"]) {
                    entry["currentA"] = ((ma / 1000.0) * 100).rounded() / 100
                }
                // PowerOutDetails["Watts"] is reported in mW on Apple Silicon PMU.
                if let mw = doubleValue(item["Watts"]) {
                    entry["watts"] = ((mw / 1000.0) * 10).rounded() / 10
                }
                if let pdMw = doubleValue(item["PDPowermW"]), pdMw > 0 {
                    entry["pdWatts"] = Int((pdMw / 1000.0).rounded())
                }
                if let vconnMw = doubleValue(item["VConnPower"]), vconnMw > 0 {
                    entry["vconnMw"] = Int(vconnMw.rounded())
                }
                portOut[idx] = entry
            }
        }

        return (power, portOut)
    }

    // MARK: - Live System Load

    private static func sampleCPUTicks() -> [UInt32]? {
        var numCPUs: natural_t = 0
        var cpuInfo: processor_info_array_t?
        var numCPUInfo: mach_msg_type_number_t = 0
        guard host_processor_info(mach_host_self(), PROCESSOR_CPU_LOAD_INFO, &numCPUs, &cpuInfo, &numCPUInfo) == KERN_SUCCESS,
              let info = cpuInfo else { return nil }
        defer {
            vm_deallocate(mach_task_self_, vm_address_t(bitPattern: info), vm_size_t(numCPUInfo) * vm_size_t(MemoryLayout<integer_t>.stride))
        }
        var totals: [UInt32] = [0, 0, 0, 0]
        for cpu in 0..<Int(numCPUs) {
            let base = cpu * Int(CPU_STATE_MAX)
            totals[0] &+= UInt32(bitPattern: info[base + Int(CPU_STATE_USER)])
            totals[1] &+= UInt32(bitPattern: info[base + Int(CPU_STATE_SYSTEM)])
            totals[2] &+= UInt32(bitPattern: info[base + Int(CPU_STATE_IDLE)])
            totals[3] &+= UInt32(bitPattern: info[base + Int(CPU_STATE_NICE)])
        }
        return totals
    }

    private static func readCPUPercent() -> Int? {
        cpuLock.lock()
        var previous = prevCpuTicks
        cpuLock.unlock()
        if previous.isEmpty {
            guard let first = sampleCPUTicks() else { return nil }
            previous = first
            usleep(60_000)
        }
        guard let current = sampleCPUTicks(), current.count == 4, previous.count == 4 else { return nil }
        cpuLock.lock()
        prevCpuTicks = current
        cpuLock.unlock()

        let user = Double(current[0] &- previous[0])
        let sys = Double(current[1] &- previous[1])
        let idle = Double(current[2] &- previous[2])
        let nice = Double(current[3] &- previous[3])
        let total = user + sys + idle + nice
        guard total > 0 else { return nil }
        return max(0, min(100, Int(((user + sys + nice) / total * 100.0).rounded())))
    }

    private static func readMemoryUsedBytes() -> (used: UInt64, total: UInt64) {
        var total: UInt64 = 0
        var totalSize = MemoryLayout<UInt64>.size
        sysctlbyname("hw.memsize", &total, &totalSize, nil, 0)

        var pageSize: vm_size_t = 0
        host_page_size(mach_host_self(), &pageSize)
        var stats = vm_statistics64()
        var count = mach_msg_type_number_t(MemoryLayout<vm_statistics64_data_t>.stride / MemoryLayout<integer_t>.stride)
        let kr = withUnsafeMutablePointer(to: &stats) {
            $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) {
                host_statistics64(mach_host_self(), HOST_VM_INFO64, $0, &count)
            }
        }
        guard kr == KERN_SUCCESS else { return (0, total) }
        let usedPages = UInt64(stats.active_count) + UInt64(stats.wire_count) + UInt64(stats.compressor_page_count)
        return (min(total, usedPages * UInt64(pageSize)), total)
    }

    private static func readGPUPercent() -> Int? {
        var iter: io_iterator_t = 0
        guard IOServiceGetMatchingServices(kIOMainPortDefault, IOServiceMatching("IOAccelerator"), &iter) == KERN_SUCCESS else { return nil }
        defer { IOObjectRelease(iter) }
        while case let service = IOIteratorNext(iter), service != 0 {
            defer { IOObjectRelease(service) }
            let props = properties(of: service)
            if let perf = props["PerformanceStatistics"] as? [String: Any],
               let util = intValue(perf["Device Utilization %"]) ?? intValue(perf["GPU Activity(%)"]) {
                return max(0, min(100, util))
            }
        }
        return nil
    }

    private static func readLive(powerTemperatureC: Int?) -> [String: Any] {
        var live: [String: Any] = [:]
        if let cpu = readCPUPercent() { live["cpuPercent"] = cpu }
        let mem = readMemoryUsedBytes()
        if mem.used > 0 { live["memoryUsedBytes"] = mem.used }
        if mem.total > 0 { live["memoryTotalBytes"] = mem.total }
        if let gpu = readGPUPercent() { live["gpuPercent"] = gpu }
        if let temp = powerTemperatureC { live["temperatureC"] = temp }
        let thermal: String = switch ProcessInfo.processInfo.thermalState {
        case .nominal: "nominal"
        case .fair: "fair"
        case .serious: "serious"
        case .critical: "critical"
        @unknown default: "nominal"
        }
        live["thermalState"] = thermal
        return live
    }

    // MARK: - Displays

    private static func readDisplays(screenNames: [UInt32: String]) -> [[String: Any]] {
        var count: UInt32 = 0
        var ids = [CGDirectDisplayID](repeating: 0, count: 16)
        guard CGGetOnlineDisplayList(16, &ids, &count) == .success, count > 0 else { return [] }
        let edids = readExternalEDIDs()
        var usedEdids = Set<Int>()
        var out: [[String: Any]] = []

        for idx in 0..<Int(count) {
            let did = ids[idx]
            let builtin = CGDisplayIsBuiltin(did) != 0
            let vendorNum = Int(CGDisplayVendorNumber(did))
            let modelNum = Int(CGDisplayModelNumber(did))
            let serialNum = CGDisplaySerialNumber(did)

            var currentMode: [String: Any]?
            if let mode = CGDisplayCopyDisplayMode(did) {
                let hz = mode.refreshRate > 0 ? (mode.refreshRate * 10).rounded() / 10 : 60.0
                currentMode = ["width": mode.pixelWidth, "height": mode.pixelHeight, "refreshHz": hz]
            }

            var maxOffered: [String: Any]?
            let opts = [kCGDisplayShowDuplicateLowResolutionModes: kCFBooleanTrue] as CFDictionary
            if let modes = CGDisplayCopyAllDisplayModes(did, opts) as? [CGDisplayMode], !modes.isEmpty {
                let best = modes.max { a, b in
                    let pa = a.pixelWidth * a.pixelHeight
                    let pb = b.pixelWidth * b.pixelHeight
                    if pa != pb { return pa < pb }
                    return a.refreshRate < b.refreshRate
                }
                if let best {
                    let hz = best.refreshRate > 0 ? (best.refreshRate * 10).rounded() / 10 : 60.0
                    maxOffered = ["width": best.pixelWidth, "height": best.pixelHeight, "refreshHz": hz]
                }
            }

            var edidMatch: [String: Any]?
            if !builtin {
                if let matchIdx = edids.indices.first(where: { !usedEdids.contains($0) && (edids[$0]["productId"] as? Int) == modelNum }) {
                    usedEdids.insert(matchIdx)
                    edidMatch = edids[matchIdx]
                } else if let fallbackIdx = edids.indices.first(where: { !usedEdids.contains($0) }) {
                    usedEdids.insert(fallbackIdx)
                    edidMatch = edids[fallbackIdx]
                }
            }

            var name = (edidMatch?["name"] as? String) ?? screenNames[did] ?? ""
            if name.isEmpty { name = builtin ? "Built-in Display" : "External Display" }

            var d: [String: Any] = [
                "id": String(did),
                "name": name,
                "builtin": builtin,
                "vendorId": hex4(vendorNum),
                "productId": hex4(modelNum)
            ]
            if let serial = edidMatch?["serial"] as? String, !serial.isEmpty {
                d["serial"] = serial
            } else if serialNum != 0 {
                d["serial"] = String(format: "%08X", serialNum)
            }
            if let mfg = edidMatch?["manufacturer"] as? String, !mfg.isEmpty { d["manufacturer"] = mfg }
            if let currentMode { d["current"] = currentMode }
            if let maxOffered { d["maxOffered"] = maxOffered }
            if let ew = edidMatch?["maxWidth"] as? Int, let eh = edidMatch?["maxHeight"] as? Int {
                var edidMax: [String: Any] = ["width": ew, "height": eh]
                let edidHz = edidMatch?["maxRefreshHz"] as? Double ?? 0
                let vRate = Double(edidMatch?["maxVRateHz"] as? Int ?? 0)
                if max(edidHz, vRate) > 0 { edidMax["refreshHz"] = max(edidHz, vRate) }
                d["edidMax"] = edidMax
            }
            if let pclk = edidMatch?["maxTimingPixelClockMHz"] as? Double ?? edidMatch?["maxPixelClockMHz"] as? Double {
                d["pixelClockMHz"] = pclk
            }
            out.append(d)
        }
        return out
    }

    // MARK: - Ports & Cables

    private static func readPorts(powerOut: [Int: [String: Any]], displays: [[String: Any]], power: [String: Any]) -> [[String: Any]] {
        var iter: io_iterator_t = 0
        guard IOServiceGetMatchingServices(kIOMainPortDefault, IOServiceMatching("IOPort"), &iter) == KERN_SUCCESS else { return [] }
        defer { IOObjectRelease(iter) }

        let externalDisplays = displays.filter { ($0["builtin"] as? Bool) != true }
        var assignedDisplays = Set<Int>()
        var ports: [[String: Any]] = []

        while case let service = IOIteratorNext(iter), service != 0 {
            defer { IOObjectRelease(service) }
            let props = properties(of: service)
            guard (props["BuiltIn"] as? Bool) == true else { continue }

            let typeDesc = (props["PortTypeDescription"] as? String) ?? ""
            let portDesc = (props["PortDescription"] as? String) ?? ""
            let portNumber = intValue(props["PortNumber"]) ?? 0
            let supported = (props["TransportsSupported"] as? [String]) ?? []
            let activeTransports = (props["TransportsActive"] as? [String]) ?? []

            let portType: String
            let label: String
            if typeDesc == "USB-C" {
                let isTB = supported.contains("CIO")
                portType = isTB ? "thunderbolt" : "usbc"
                label = isTB ? "Thunderbolt \(portNumber)" : "USB-C \(portNumber)"
            } else if typeDesc == "HDMI" {
                portType = "hdmi"
                label = portNumber > 1 ? "HDMI \(portNumber)" : "HDMI"
            } else if typeDesc == "MagSafe 3" {
                portType = "magsafe"
                label = "MagSafe 3"
            } else if typeDesc == "SD Card" {
                portType = "sd"
                label = "SD Card"
            } else {
                continue
            }

            let connected = (props["ConnectionActive"] as? Bool) == true
            let orientNum = intValue(props["PlugOrientation"]) ?? 0
            let orientation = orientNum == 1 ? "normal" : orientNum == 2 ? "flipped" : "none"
            let activeCable = (props["ActiveCable"] as? Bool) == true
            let opticalCable = (props["OpticalCable"] as? Bool) == true
            let dpPinAssign = (props["DisplayPortPinAssignment"] as? Bool) == true

            var pinConfig: [String: Int] = [:]
            if let rawPins = props["Pin Configuration"] as? [String: Any] {
                for (k, v) in rawPins {
                    if let n = intValue(v) { pinConfig[k] = n }
                }
            }

            var cable: [String: Any]?
            var device: [String: Any]?
            var dpLink: [String: Any]?
            var portPower: [String: Any]?

            let directKids = children(of: service)
            for kid in directKids {
                defer { IOObjectRelease(kid) }
                let cls = ioClassName(of: kid)
                let kProps = properties(of: kid)

                if cls == "IOPortTransportStateCC" {
                    let grandKids = children(of: kid)
                    var ccSpecRev = intValue(kProps["Specification Revision"])
                    // Check CC properties for SOP1 cable E-Marker directly if present.
                    if let sop1Vdos = kProps["VDOs (SOP1)"] as? [Data], !sop1Vdos.isEmpty {
                        cable = parseCableVDOs(sop1Vdos, activeFlag: activeCable, opticalFlag: opticalCable, specRev: ccSpecRev)
                    } else if let vid1 = intValue(kProps["Vendor ID (SOP1)"]), vid1 != 0 {
                        cable = ["hasEMarker": true, "active": activeCable, "optical": opticalCable, "vendorId": hex4(vid1)]
                        if let pid1 = intValue(kProps["Product ID (SOP1)"]), pid1 != 0 { cable?["productId"] = hex4(pid1) }
                    }
                    for gk in grandKids {
                        defer { IOObjectRelease(gk) }
                        let gkCls = ioClassName(of: gk)
                        guard gkCls == "IOPortTransportComponentCCUSBPDSOP" else { continue }
                        let gkProps = properties(of: gk)
                        let addrDesc = ((gkProps["AddressDescription"] as? String) ?? (gkProps["ComponentName"] as? String) ?? "").uppercased()
                        let addr = intValue(gkProps["Address"]) ?? 0
                        let specRev = intValue(gkProps["Specification Revision"]) ?? ccSpecRev
                        ccSpecRev = specRev
                        let meta = gkProps["Metadata"] as? [String: Any]
                        let vdos = (gkProps["VDOs"] as? [Data]) ?? (meta?["VDOs"] as? [Data]) ?? []
                        let isCableSOP = addrDesc == "SOP1" || addrDesc == "SOP'" || addr == 2
                        let firstProductType = vdos.first.flatMap(leUInt32).map { Int(($0 >> 27) & 0x7) } ?? -1
                        if isCableSOP || firstProductType == 3 || firstProductType == 4 {
                            if !vdos.isEmpty {
                                cable = parseCableVDOs(vdos, activeFlag: activeCable, opticalFlag: opticalCable, specRev: specRev)
                            } else {
                                var c: [String: Any] = ["hasEMarker": true, "active": activeCable, "optical": opticalCable]
                                if let vid = intValue(gkProps["Vendor ID"]), vid != 0 { c["vendorId"] = hex4(vid) }
                                if let pid = intValue(gkProps["Product ID"]), pid != 0 { c["productId"] = hex4(pid) }
                                cable = c
                            }
                        }
                    }
                } else if cls == "IOPortTransportStateDisplayPort" {
                    let dpActive = (kProps["Active"] as? Bool) == true
                    let laneCount = intValue(kProps["LaneCount"]) ?? 0
                    let rate = (kProps["LinkRateDescription"] as? String) ?? ""
                    if dpActive || laneCount > 0 || (rate != "" && rate != "No Link") {
                        dpLink = [
                            "active": dpActive,
                            "linkRate": rate,
                            "laneCount": laneCount,
                            "maxLaneCount": intValue(kProps["MaxLaneCount"]) ?? 0,
                            "tunneled": (kProps["Tunneled"] as? Bool) == true
                        ]
                    }
                } else if cls == "IOPortTransportStateCIO" || cls == "IOPortTransportStateUSB3" || cls == "IOPortTransportStateUSB2" {
                    guard (kProps["Active"] as? Bool) == true else { continue }
                    let meta = kProps["Metadata"] as? [String: Any]
                    let prod = (kProps["Product"] as? String) ?? (meta?["Product"] as? String) ?? ""
                    let mfg = (kProps["Manufacturer"] as? String) ?? (meta?["Manufacturer"] as? String) ?? ""
                    let rate = (kProps["DataRateDescription"] as? String) ?? ""
                    let gen = (kProps["GenerationDescription"] as? String) ?? (kProps["TransportTypeDescription"] as? String) ?? ""
                    let vid = intValue(kProps["Vendor ID"]) ?? intValue(meta?["Vendor ID"])
                    let pid = intValue(kProps["Product ID"]) ?? intValue(meta?["Product ID"])
                    let serial = (kProps["Serial Number"] as? String) ?? (meta?["Serial Number"] as? String) ?? ""
                    let priority = cls == "IOPortTransportStateCIO" ? 3 : cls == "IOPortTransportStateUSB3" ? 2 : 1
                    let existingPrio = (device?["_prio"] as? Int) ?? 0
                    if priority >= existingPrio && (!prod.isEmpty || !rate.isEmpty) {
                        var d: [String: Any] = ["_prio": priority]
                        if !prod.isEmpty { d["name"] = prod }
                        if !mfg.isEmpty { d["manufacturer"] = mfg }
                        if !rate.isEmpty { d["dataRate"] = rate }
                        if !gen.isEmpty { d["protocol"] = gen }
                        if let vid, vid != 0 { d["vendorId"] = hex4(vid) }
                        if let pid, pid != 0 { d["productId"] = hex4(pid) }
                        if !serial.isEmpty { d["serial"] = serial }
                        device = d
                    }
                } else if cls == "IOPortFeaturePowerIn" {
                    let grandKids = children(of: kid)
                    for gk in grandKids {
                        defer { IOObjectRelease(gk) }
                        guard ioClassName(of: gk) == "IOPortFeaturePowerSource" else { continue }
                        let gkProps = properties(of: gk)
                        guard (gkProps["PowerSourceName"] as? String) == "USB-PD" else { continue }
                        let hasWin = gkProps["WinningPowerSourceOption"] as? [String: Any]
                        let isActiveIn = (kProps["Active"] as? Bool) == true || hasWin != nil
                        if isActiveIn {
                            var p: [String: Any] = ["role": "in"]
                            if let win = hasWin {
                                if let mv = doubleValue(win["Voltage (mV)"]), mv > 0 { p["voltageV"] = ((mv / 1000.0) * 10).rounded() / 10 }
                                if let ma = doubleValue(win["Max Current (mA)"]), ma > 0 { p["currentA"] = ((ma / 1000.0) * 100).rounded() / 100 }
                                if let mw = doubleValue(win["Max Power (mW)"]), mw > 0 { p["pdWatts"] = Int((mw / 1000.0).rounded()) }
                            }
                            if let opts = gkProps["PowerSourceOptions"] as? [[String: Any]] {
                                let pdOptions: [[String: Any]] = opts.compactMap { o in
                                    guard let mv = doubleValue(o["Voltage (mV)"]), let ma = doubleValue(o["Max Current (mA)"]), mv > 0, ma > 0 else { return nil }
                                    return [
                                        "voltageV": ((mv / 1000.0) * 10).rounded() / 10,
                                        "currentA": ((ma / 1000.0) * 100).rounded() / 100,
                                        "watts": Int((mv * ma / 1_000_000.0).rounded())
                                    ]
                                }.sorted { ($0["watts"] as? Int ?? 0) < ($1["watts"] as? Int ?? 0) }
                                if !pdOptions.isEmpty { p["pdOptions"] = pdOptions }
                            }
                            if let sysV = power["voltageV"] as? Double, let sysA = power["currentA"] as? Double, let sysW = power["inputWatts"] as? Double {
                                p["watts"] = sysW
                                if let adV = p["voltageV"] as? Double, adV > sysV && sysA >= 0.3 {
                                    let mohm = Int(((adV - sysV) / sysA * 1000.0).rounded())
                                    if mohm > 0 && mohm < 5000 { p["resistanceMohm"] = mohm }
                                }
                            }
                            portPower = p
                        }
                    }
                }
            }

            if device != nil { device?.removeValue(forKey: "_prio") }

            if (portType == "usbc" || portType == "thunderbolt") && connected {
                if cable == nil {
                    cable = ["hasEMarker": false, "active": activeCable, "optical": opticalCable]
                }
                if portPower == nil, let outPower = powerOut[portNumber] {
                    portPower = outPower
                }
            }

            var displayId: String?
            if connected && (dpLink != nil || (portType == "hdmi" && activeTransports.contains("DisplayPort"))) {
                if let idx = externalDisplays.indices.first(where: { !assignedDisplays.contains($0) }) {
                    assignedDisplays.insert(idx)
                    displayId = externalDisplays[idx]["id"] as? String
                }
            }

            var port: [String: Any] = [
                "id": portDesc.isEmpty ? "\(portType)-\(portNumber)" : portDesc,
                "label": label,
                "portType": portType,
                "portNumber": portNumber,
                "connected": connected,
                "orientation": orientation,
                "transportsSupported": supported,
                "transportsActive": activeTransports,
                "dpPinAssignment": dpPinAssign
            ]
            if !pinConfig.isEmpty { port["pinConfig"] = pinConfig }
            if let cable { port["cable"] = cable }
            if let device { port["device"] = device }
            if let dpLink { port["dpLink"] = dpLink }
            if let portPower { port["power"] = portPower }
            if let displayId { port["displayId"] = displayId }
            ports.append(port)
        }

        let order: [String: Int] = ["thunderbolt": 0, "usbc": 1, "hdmi": 2, "magsafe": 3, "sd": 4]
        ports.sort {
            let oa = order[$0["portType"] as? String ?? ""] ?? 9
            let ob = order[$1["portType"] as? String ?? ""] ?? 9
            if oa != ob { return oa < ob }
            return ($0["portNumber"] as? Int ?? 0) < ($1["portNumber"] as? Int ?? 0)
        }
        return ports
    }

    // MARK: - Volumes & Peripherals

    private static func readVolumes() -> [[String: Any]] {
        let keys: [URLResourceKey] = [.volumeNameKey, .volumeIsLocalKey, .volumeIsInternalKey, .volumeIsRemovableKey, .volumeIsEjectableKey, .volumeTotalCapacityKey, .volumeAvailableCapacityForImportantUsageKey]
        guard let urls = FileManager.default.mountedVolumeURLs(includingResourceValuesForKeys: keys, options: [.skipHiddenVolumes]) else { return [] }
        var out: [[String: Any]] = []
        for url in urls {
            guard url.path != "/", let v = try? url.resourceValues(forKeys: Set(keys)) else { continue }
            guard v.volumeIsLocal == true else { continue }
            let isExternal = (v.volumeIsInternal == false) || (v.volumeIsRemovable == true) || (v.volumeIsEjectable == true)
            guard isExternal else { continue }
            let total = v.volumeTotalCapacity ?? 0
            guard total > 0 else { continue }
            let free = max(0, Int(v.volumeAvailableCapacityForImportantUsage ?? 0))
            let name = (v.volumeName ?? url.lastPathComponent).trimmingCharacters(in: .whitespacesAndNewlines)
            guard !name.isEmpty else { continue }
            out.append(["name": name, "path": url.path, "totalBytes": total, "freeBytes": min(free, total), "external": true])
        }
        return out
    }

    private static func readPeripherals() -> [[String: Any]] {
        var out: [[String: Any]] = []
        var seen = Set<String>()

        var hidIter: io_iterator_t = 0
        if IOServiceGetMatchingServices(kIOMainPortDefault, IOServiceMatching("AppleDeviceManagementHIDEventService"), &hidIter) == KERN_SUCCESS {
            defer { IOObjectRelease(hidIter) }
            while case let s = IOIteratorNext(hidIter), s != 0 {
                defer { IOObjectRelease(s) }
                let p = properties(of: s)
                let transport = (p["Transport"] as? String) ?? ""
                if transport == "FIFO" || transport.isEmpty { continue }
                let name = ((p["Product"] as? String) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                guard !name.isEmpty else { continue }
                let vid = intValue(p["VendorID"]) ?? 0
                let pid = intValue(p["ProductID"]) ?? 0
                let key = "hid:\(hex4(vid)):\(hex4(pid)):\(name.lowercased())"
                guard !seen.contains(key) else { continue }
                seen.insert(key)
                var item: [String: Any] = ["kind": "hid", "name": name, "transport": transport]
                if vid != 0 { item["vendorId"] = hex4(vid) }
                if pid != 0 { item["productId"] = hex4(pid) }
                if let battery = intValue(p["BatteryPercent"]), battery >= 0 && battery <= 100 {
                    item["batteryPercent"] = battery
                }
                if let addr = p["DeviceAddress"] as? String, !addr.isEmpty { item["serial"] = addr }
                out.append(item)
            }
        }

        var usbIter: io_iterator_t = 0
        if IOServiceGetMatchingServices(kIOMainPortDefault, IOServiceMatching("IOUSBHostDevice"), &usbIter) == KERN_SUCCESS {
            defer { IOObjectRelease(usbIter) }
            while case let s = IOIteratorNext(usbIter), s != 0 {
                defer { IOObjectRelease(s) }
                let p = properties(of: s)
                // Skip generic USB hubs (Device Class 9) and internal Apple T2/controller bridges without product names.
                if intValue(p["Device Class"]) == 9 || intValue(p["bDeviceClass"]) == 9 { continue }
                let name = ((p["USB Product Name"] as? String) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                guard !name.isEmpty else { continue }
                let mfg = ((p["USB Vendor Name"] as? String) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                let vid = intValue(p["idVendor"]) ?? 0
                let pid = intValue(p["idProduct"]) ?? 0
                let serial = ((p["USB Serial Number"] as? String) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                let key = "usb:\(hex4(vid)):\(hex4(pid)):\(serial.isEmpty ? name.lowercased() : serial)"
                guard !seen.contains(key) else { continue }
                seen.insert(key)
                var item: [String: Any] = ["kind": "usb", "name": name, "transport": "USB"]
                if !mfg.isEmpty { item["manufacturer"] = mfg }
                if vid != 0 { item["vendorId"] = hex4(vid) }
                if pid != 0 { item["productId"] = hex4(pid) }
                if !serial.isEmpty { item["serial"] = serial }
                if let speedCode = intValue(p["Device Speed"]) {
                    let speed: String = switch speedCode {
                    case 0, 1: "12 Mbps"
                    case 2: "480 Mbps"
                    case 3: "5 Gbps"
                    case 4: "10 Gbps"
                    case 5: "20 Gbps"
                    default: ""
                    }
                    if !speed.isEmpty { item["speed"] = speed }
                }
                out.append(item)
            }
        }

        return out
    }

    // MARK: - Public Entry Point

    static func read(screenNames: [UInt32: String] = [:]) -> [String: Any] {
        let (power, portOut) = readPower()
        let displays = readDisplays(screenNames: screenNames)
        let ports = readPorts(powerOut: portOut, displays: displays, power: power)
        let live = readLive(powerTemperatureC: power["temperatureC"] as? Int)
        return [
            "ok": true,
            "at": ISO8601DateFormatter().string(from: Date()),
            "uptimeSeconds": Int(ProcessInfo.processInfo.systemUptime.rounded()),
            "power": power,
            "live": live,
            "ports": ports,
            "displays": displays,
            "volumes": readVolumes(),
            "peripherals": readPeripherals()
        ]
    }
}

// MARK: - Native Self-Tests

func testDeviceHardware() {
    // 1. Cable E-Marker VDO decoding (100W USB4 40Gbps <1m, 240W EPR active cable, empty)
    let vdo100w: [Data] = [
        Data([0xa4, 0x25, 0x00, 0x18]), // VID 0x25a4, productType = 3 (passive cable)
        Data([0, 0, 0, 0]),
        Data([0, 0, 0x10, 0x7e]),       // PID 0x7e10
        Data([0x43, 0x20, 0x00, 0x00])  // speed=3 (40Gbps), current=2 (5A), vbus=0 (20V), latency=1 (<1m)
    ]
    let c1 = DeviceHardware.parseCableVDOs(vdo100w, specRev: 3)
    precondition(c1["hasEMarker"] as? Bool == true)
    precondition(c1["vendorId"] as? String == "0x25a4")
    precondition(c1["productId"] as? String == "0x7e10")
    precondition(c1["maxPowerW"] as? Int == 100 && c1["maxCurrentA"] as? Int == 5 && c1["maxVoltageV"] as? Int == 20)
    precondition(c1["maxSpeed"] as? String == "USB4 (40 Gbps)" && c1["lengthHint"] as? String == "<1m")
    precondition(c1["active"] as? Bool == false)

    let vdo240w: [Data] = [
        Data([0xac, 0x05, 0x00, 0x20]), // VID 0x05ac (Apple), productType = 4 (active cable)
        Data([0, 0, 0, 0]),
        Data([0, 0, 0x01, 0x00]),
        Data([0x44, 0x46, 0x00, 0x00])  // speed=4 (80Gbps), current=2 (5A), vbus=3 (50V -> 240W cap), latency=2 (~1m)
    ]
    let c2 = DeviceHardware.parseCableVDOs(vdo240w, specRev: 3)
    precondition(c2["active"] as? Bool == true && c2["maxPowerW"] as? Int == 240 && c2["maxVoltageV"] as? Int == 50)
    precondition(c2["maxSpeed"] as? String == "USB4 (80 Gbps)" && c2["lengthHint"] as? String == "~1m")

    // 2. EDID parsing (128-byte base + 128-byte DisplayID 2.0 Type VII 3840x2160 @ 160Hz)
    var edid = [UInt8](repeating: 0, count: 256)
    let header: [UInt8] = [0x00, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0x00]
    for i in 0..<8 { edid[i] = header[i] }
    // Manufacturer "SAM" (S=19, A=1, M=13 -> 0x4C2D)
    edid[8] = 0x4C; edid[9] = 0x2D
    edid[10] = 0x34; edid[11] = 0x12 // product 0x1234
    edid[126] = 1 // 1 extension block
    // Block 0 (54): Monitor name "GB27V1"
    edid[54] = 0; edid[55] = 0; edid[56] = 0; edid[57] = 0xFC; edid[58] = 0
    for (i, ch) in Array("GB27V1\n".utf8).enumerated() { edid[59 + i] = ch }
    // Block 1 (72): 3840x2160 @ 60Hz (594.00 MHz -> 59400 = 0xE808, total 4400x2250)
    edid[72] = 0x08; edid[73] = 0xE8
    edid[74] = 0x00; edid[75] = 0x30; edid[76] = 0xF2 // hActive=3840, hBlank=560
    edid[77] = 0x70; edid[78] = 0x5A; edid[79] = 0x80 // vActive=2160, vBlank=90

    // DisplayID 2.0 extension at 128: tag 0x70, rev 0x20, payloadLen 23
    edid[128] = 0x70; edid[129] = 0x20; edid[130] = 23
    // Subblock Type VII (0x22), rev 0, len 20 at 133..155
    edid[133] = 0x22; edid[134] = 0x00; edid[135] = 20
    // 3840x2160 @ 160Hz: hTotal=3920 (hActive=3840, hBlank=80), vTotal=2250 (vActive=2160, vBlank=90) -> pclk = 3920*2250*160 = 1,411,200 kHz -> raw = 1,411,199
    let pclkRaw: UInt32 = 1_411_199
    edid[136] = UInt8(pclkRaw & 0xFF)
    edid[137] = UInt8((pclkRaw >> 8) & 0xFF)
    edid[138] = UInt8((pclkRaw >> 16) & 0xFF)
    let hActMinus1 = 3839, hBlkMinus1 = 79, vActMinus1 = 2159, vBlkMinus1 = 89
    edid[140] = UInt8(hActMinus1 & 0xFF); edid[141] = UInt8(hActMinus1 >> 8)
    edid[142] = UInt8(hBlkMinus1 & 0xFF); edid[143] = UInt8(hBlkMinus1 >> 8)
    edid[148] = UInt8(vActMinus1 & 0xFF); edid[149] = UInt8(vActMinus1 >> 8)
    edid[150] = UInt8(vBlkMinus1 & 0xFF); edid[151] = UInt8(vBlkMinus1 >> 8)

    let parsedEdid = DeviceHardware.parseEDID(Data(edid))
    precondition(parsedEdid?["manufacturer"] as? String == "SAM")
    precondition(parsedEdid?["name"] as? String == "GB27V1")
    precondition(parsedEdid?["maxWidth"] as? Int == 3840 && parsedEdid?["maxHeight"] as? Int == 2160)
    precondition((parsedEdid?["maxRefreshHz"] as? Double ?? 0) >= 159.5)
    precondition(DeviceHardware.parseEDID(Data([1, 2, 3])) == nil)

    // 3. Live read on this Mac: succeeds, has uptime and memory, serializes cleanly, never contains hardware UUID
    let here = DeviceHardware.read()
    precondition(here["ok"] as? Bool == true)
    precondition((here["uptimeSeconds"] as? Int ?? 0) > 0)
    let live = here["live"] as? [String: Any]
    precondition((live?["memoryTotalBytes"] as? UInt64 ?? 0) > 0)
    let json = String(data: try! JSONSerialization.data(withJSONObject: here), encoding: .utf8)!
    let uuid = DeviceInfo.platformText(kIOPlatformUUIDKey)
    precondition(uuid.isEmpty || !json.contains(uuid), "hardware UUID must never appear in hardware telemetry")
    print("PASS: device hardware: E-Marker VDOs, EDID + DisplayID 2.0 parsing, live Mac telemetry, ports, displays, UUID absent")
}
