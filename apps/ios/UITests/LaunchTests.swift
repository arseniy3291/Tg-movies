import XCTest
import UIKit

final class LaunchTests: XCTestCase {
    func testLocalInterfaceStartsWithoutHostedServer() {
        let app = XCUIApplication()
        app.launch()
        let web = app.webViews.firstMatch
        XCTAssertTrue(web.waitForExistence(timeout: 30), "Local server should start the bundled interface")
        XCTAssertTrue(web.buttons["Поиск"].firstMatch.waitForExistence(timeout: 20))
        sleep(6)
        tapVisibleButton("Поиск", in: web)
        XCTAssertTrue(web.textFields.firstMatch.waitForExistence(timeout: 5))
        let screenshot = XCTAttachment(screenshot: app.screenshot())
        screenshot.name = "CineGram search"
        screenshot.lifetime = .keepAlways
        add(screenshot)
    }

    func testWebsiteNavigationAndLayout() {
        let app = XCUIApplication()
        app.launch()
        let web = app.webViews.firstMatch
        XCTAssertTrue(web.waitForExistence(timeout: 30))
        XCTAssertTrue(web.buttons["История"].firstMatch.waitForExistence(timeout: 20))
        sleep(6)

        let labels = ["Главная", "Мой список", "История", "Настройки"]
        let buttons = labels.map { web.buttons[$0].firstMatch }
        for (label, button) in zip(labels, buttons) {
            XCTAssertTrue(button.isHittable, "Missing visible website navigation button: \(label)")
        }
        let frames = buttons.map(\.frame)
        if UIDevice.current.userInterfaceIdiom == .pad {
            XCTAssertLessThan(frames[0].midX, web.frame.minX + web.frame.width * 0.3)
            for index in 1..<frames.count {
                XCTAssertEqual(frames[index].midX, frames[0].midX, accuracy: 3)
                XCTAssertGreaterThan(frames[index].midY, frames[index - 1].midY)
            }
        } else {
            XCTAssertGreaterThan(frames[0].midY, web.frame.minY + web.frame.height * 0.7)
            for index in 1..<frames.count {
                XCTAssertEqual(frames[index].midY, frames[0].midY, accuracy: 3)
                XCTAssertGreaterThan(frames[index].midX, frames[index - 1].midX)
            }
        }

        tapVisibleButton("Мой список", in: web)
        XCTAssertTrue(web.staticTexts["Список пуст"].firstMatch.waitForExistence(timeout: 5))
        tapVisibleButton("История", in: web)
        XCTAssertTrue(web.buttons["Очистить"].firstMatch.waitForExistence(timeout: 5))
        let screenshot = XCTAttachment(screenshot: app.screenshot())
        screenshot.name = "CineGram history and website navigation"
        screenshot.lifetime = .keepAlways
        add(screenshot)
        tapVisibleButton("Настройки", in: web)
        XCTAssertTrue(web.staticTexts["Светлая тема"].firstMatch.waitForExistence(timeout: 5))
        tapVisibleButton("Главная", in: web)
        tapVisibleButton("Аккаунт", in: web)
        XCTAssertTrue(web.staticTexts["С возвращением"].firstMatch.waitForExistence(timeout: 5))
        tapVisibleButton("Главная", in: web)
        tapVisibleButton("Поиск", in: web)
        XCTAssertTrue(web.textFields.firstMatch.waitForExistence(timeout: 5))
    }

    private func tapVisibleButton(_ label: String, in web: XCUIElement, file: StaticString = #filePath, line: UInt = #line) {
        let matches = web.buttons.matching(identifier: label)
        guard let button = matches.allElementsBoundByIndex.first(where: { $0.isHittable }) else {
            XCTFail("No hittable button named \(label)", file: file, line: line)
            return
        }
        button.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
    }
}
