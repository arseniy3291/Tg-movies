import XCTest
import UIKit
final class LaunchTests:XCTestCase {
    func testLocalInterfaceStartsWithoutHostedServer() {
        let app = XCUIApplication();app.launch()
        XCTAssertTrue(app.webViews.firstMatch.waitForExistence(timeout:30),"Local server should start the bundled interface")
        XCTAssertTrue(app.buttons["Поиск"].firstMatch.waitForExistence(timeout:20))
        sleep(6)
        // WebKit can report a hittable point outside this circular button's clipped corners.
        tapVisibleButton("Поиск", in: app)
        XCTAssertTrue(app.webViews.textFields.firstMatch.waitForExistence(timeout:5))
        let screenshot = XCTAttachment(screenshot:app.screenshot());screenshot.name = "CineGram on iOS simulator";screenshot.lifetime = .keepAlways;add(screenshot)
    }
}

extension LaunchTests {
    func testGlassNavigationKeepsCollectionsAndProfileScreensReachable() throws {
        if #unavailable(iOS 26.0) { try XCTSkipIf(UIDevice.current.userInterfaceIdiom == .pad, "Native glass on iPad requires iPadOS 26") }
        let app = XCUIApplication()
        app.launch()
        let web = app.webViews.firstMatch
        XCTAssertTrue(web.waitForExistence(timeout: 30))
        XCTAssertTrue(app.buttons["Закладки"].firstMatch.waitForExistence(timeout: 20))
        // Let the startup overlay finish before interacting with controls below it.
        sleep(6)

        for label in ["Главная", "Закладки", "Профиль", "Поиск"] {
            XCTAssertTrue(app.buttons.matching(identifier: label).allElementsBoundByIndex.contains { $0.isHittable }, "Missing visible navigation button: \(label)")
        }

        tapVisibleButton("Закладки", in: app)
        XCTAssertTrue(web.staticTexts["Мой список"].firstMatch.waitForExistence(timeout: 5))
        tapVisibleButton("Профиль", in: app)
        XCTAssertTrue(web.staticTexts["Светлая тема"].firstMatch.waitForExistence(timeout: 5))
        tapVisibleButton("Главная", in: app)

        tapVisibleButton("Поиск", in: app)
        XCTAssertTrue(web.textFields.firstMatch.waitForExistence(timeout: 5), "Floating search should open the search field")
        let screenshot = XCTAttachment(screenshot: app.screenshot())
        screenshot.name = "Liquid Glass navigation search"
        screenshot.lifetime = .keepAlways
        add(screenshot)
    }

    private func tapVisibleButton(_ label: String, in web: XCUIElement, file: StaticString = #filePath, line: UInt = #line) {
        let matches = web.buttons.matching(identifier: label)
        guard let button = matches.allElementsBoundByIndex.first(where: { $0.isHittable }) else {
            XCTFail("No hittable button named \(label)", file: file, line: line)
            return
        }
        // Center taps avoid clipped corners of circular WebKit buttons.
        button.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
    }
}
