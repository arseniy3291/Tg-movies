import Foundation
import RustCatalog

enum Catalog {
    private enum Operation: Int32 { case path, cards }

    static func path(for request: LocalRequest) throws -> String? {
        let input = try JSONSerialization.data(withJSONObject: ["path": request.path, "query": request.query])
        return try JSONDecoder().decode(String?.self, from: run(.path, input))
    }

    static func cards(from data: Data) throws -> LocalResponse {
        LocalResponse(data: try run(.cards, data))
    }

    static func movie(id: String, film: Data, staff: Data?) throws -> LocalResponse {
        let output = film.withUnsafeBytes { filmBytes in
            (staff ?? Data()).withUnsafeBytes { staffBytes in
                cinegram_catalog_movie(
                    id, filmBytes.bindMemory(to: UInt8.self).baseAddress, filmBytes.count,
                    staffBytes.bindMemory(to: UInt8.self).baseAddress, staffBytes.count
                )
            }
        }
        return LocalResponse(data: try copy(output))
    }

    private static func run(_ operation: Operation, _ input: Data) throws -> Data {
        let output = input.withUnsafeBytes { bytes in
            cinegram_catalog_run(operation.rawValue, bytes.bindMemory(to: UInt8.self).baseAddress, bytes.count)
        }
        return try copy(output)
    }

    private static func copy(_ output: CineGramCatalogBuffer) throws -> Data {
        guard let bytes = output.data else {
            throw CinemaError.message("Не удалось обработать данные каталога")
        }
        defer { cinegram_catalog_free(output) }
        return Data(bytes: bytes, count: output.length)
    }
}
