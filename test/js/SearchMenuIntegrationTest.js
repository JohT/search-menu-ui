"use strict";

var JSDOM = require("jsdom").JSDOM;
var searchmenu = require("../../src/js/search-menu-ui");
var Resolver = require("data-restructor/devdist/templateResolver").Resolver;

describe("Search menu with a page and a search service", function () {
  var originalWindow, originalDocument, api, input, results, service;

  beforeEach(function () {
    originalWindow = global.window;
    originalDocument = global.document;
    global.window = new JSDOM(
      '<div id="searcharea"><input id="searchinputtext">' +
      '<div id="searchresults"><ul id="searchmatches"></ul><ul id="searchfilters"></ul></div>' +
      '<div id="searchdetails"><ul id="searchdetailentries"></ul></div>' +
      '<div id="searchfilteroptions"><ul id="searchfilteroptionentries"></ul></div></div>',
      { url: "https://example.org:8443/shop/index.html?q=test" }
    ).window;
    global.document = window.document;
    jasmine.clock().install();
    window.setTimeout = function (handler, delay) {
      return setTimeout(handler.bind(window), delay);
    };
    window.clearTimeout = clearTimeout;
    input = document.getElementById("searchinputtext");
    results = [{ displayName: "Book", value: "42", details: [] }];
    service = jasmine.createSpy("search").and.callFake(function (parameters, done) {
      done(results);
    });
    api = new searchmenu.SearchMenuAPI()
      .searchService(service)
      .templateResolver(function (template, data) {
        return new Resolver(data).resolveTemplate(template);
      })
      .waitBeforeSearch(10);
  });

  afterEach(function () {
    jasmine.clock().uninstall();
    window.close();
    global.document = originalDocument;
    global.window = originalWindow;
  });

  it("should use text, summary and class templates from the results list", function () {
    var matches = document.getElementById("searchmatches");
    matches.setAttribute("data-entry-template", "<b>{{value}}</b>");
    matches.setAttribute("data-summary-template", "{{summaries[0].value}}");
    matches.setAttribute("data-class-template", "item {{category}}");
    var author = { category: "author", summaries: [{ value: "Jane" }] };
    results.push(author);
    spyOn(api.config, "resolveTemplate").and.callThrough();
    api.start();
    type("book");
    expect(matches.firstChild.firstChild.textContent).toEqual("42");
    expect(matches.lastChild.firstChild.nodeValue).toEqual("Jane");
    expect(matches.lastChild.className).toEqual("item author");
    expect(api.config.resolveTemplate).not.toHaveBeenCalledWith("<b>{{value}}</b>", author);
  });

  it("should read the other lists independently and ignore empty attributes", function () {
    document.getElementById("searchdetailentries").setAttribute("data-entry-template", "Detail");
    document.getElementById("searchfilteroptionentries").setAttribute("data-entry-template", "Option");
    document.getElementById("searchfilters").setAttribute("data-summary-template", "Filter");
    document.getElementById("searchmatches").setAttribute("data-entry-template", "");
    var config = api.start().config;
    expect(config.detailView.listEntryTextTemplate).toEqual("Detail");
    expect(config.filterOptionsView.listEntryTextTemplate).toEqual("Option");
    expect(config.filtersView.listEntrySummaryTemplate).toEqual("Filter");
    expect(config.resultsView.listEntryTextTemplate).toEqual("{{abbreviation}} {{displayName}}");
  });

  it("should override only the HTML templates explicitly set in JavaScript", function () {
    var matches = document.getElementById("searchmatches");
    matches.id = "custommatches";
    matches.setAttribute("data-entry-template", "From HTML");
    matches.setAttribute("data-summary-template", "HTML summary");
    matches.setAttribute("data-class-template", "html-class");
    var view = new searchmenu.SearchViewDescriptionBuilder(api.config.resultsView)
      .listParentElementId(matches.id)
      .listEntryTextTemplate("From JavaScript").build();
    results.push({ summaries: [{ value: "Jane" }] });
    api.resultsView(view).start();
    type("book");
    expect(matches.firstChild.firstChild.nodeValue).toEqual("From JavaScript");
    expect(matches.lastChild.firstChild.nodeValue).toEqual("HTML summary");
    expect(matches.lastChild.className).toEqual("html-class");
    expect(view.listEntrySummaryTemplate).not.toEqual("HTML summary");
  });

  it("should respect an explicit template even if it matches the built-in default", function () {
    var list = document.getElementById("searchfilters");
    list.setAttribute("data-summary-template", "HTML summary");
    list.setAttribute("data-class-template", "html-class");
    var defaultClass = api.config.filtersView.listEntryStyleClassTemplate;
    var view = new searchmenu.SearchViewDescriptionBuilder(api.config.filtersView)
      .listEntryStyleClassTemplate(defaultClass).build();
    var config = api.filtersView(view).start().config;
    expect(config.filtersView.listEntryStyleClassTemplate).toEqual(defaultClass);
    expect(config.filtersView.listEntrySummaryTemplate).toEqual("HTML summary");
  });

  it("should merge a plain JavaScript view with the list templates", function () {
    var list = document.getElementById("searchdetailentries");
    list.setAttribute("data-entry-template", "HTML entry");
    list.setAttribute("data-summary-template", "HTML summary");
    var config = api.detailView({ listEntrySummaryTemplate: "JS summary" }).start().config;
    expect(config.detailView.listEntryTextTemplate).toEqual("HTML entry");
    expect(config.detailView.listEntrySummaryTemplate).toEqual("JS summary");
    expect(config.detailView.listEntryElementIdPrefix).toEqual("detail");
  });

  it("should preserve JavaScript changes made directly to a copy of a built-in view", function () {
    var matches = document.getElementById("searchmatches");
    matches.setAttribute("data-entry-template", "HTML entry");
    matches.setAttribute("data-summary-template", "HTML summary");
    var view = Object.assign({}, api.config.resultsView, { listEntryTextTemplate: "JS entry" });
    var config = api.resultsView(view).start().config;
    expect(config.resultsView.listEntryTextTemplate).toEqual("JS entry");
    expect(config.resultsView.listEntrySummaryTemplate).toEqual("HTML summary");
  });

  function type(text) {
    input.value = text;
    input.dispatchEvent(new window.KeyboardEvent("keyup", { key: "k" }));
    jasmine.clock().tick(10);
  }

  function press(id, key) {
    document.getElementById(id).dispatchEvent(new window.KeyboardEvent("keydown", { key: key }));
  }

  function followLink(template) {
    var link = { fieldName: "action", value: "open", urltemplate: [{ value: template }] };
    results.push({ options: [link], "default": [link] });
    spyOn(api.config, "navigateTo");
    api.start();
    type("book");
    press("result--1", "Enter");
    return api.config.navigateTo.calls.mostRecent().args[0];
  }

  it("should resolve the current host including its port alongside result fields", function () {
    expect(followLink("https://{{domain}}/book/{{value}}")).toEqual("https://example.org:8443/book/42");
  });

  it("should resolve the page directory without the query string", function () {
    expect(followLink("{{baseurl}}item/{{value}}")).toEqual("https://example.org:8443/shop/item/42");
  });

  it("should prefer page variables over result fields with the same names", function () {
    results[0].baseurl = "other";
    results[0].domain = "other";
    expect(followLink("{{baseurl}}?host={{domain}}")).toEqual("https://example.org:8443/shop/?host=example.org:8443");
  });

  it("should respect the document base and replace repeated URL variables", function () {
    document.head.innerHTML = '<base href="/catalog/">';
    expect(followLink("{{baseurl}}?host={{domain}}&src={{domain}}"))
      .toEqual("https://example.org:8443/catalog/?host=example.org:8443&src=example.org:8443");
  });

  it("should still refresh a page without submenu containers", function () {
    document.getElementById("searchfilteroptions").remove();
    document.getElementById("searchdetails").remove();
    api.start();
    type("book");
    expect(document.getElementById("searchmatches").textContent).toContain("Book");
  });

  it("should retry a slow search on refocus and ignore the cancelled response", function () {
    service.and.stub();
    api.waitBeforeClose(20).start();
    input.focus();
    type("book");
    input.blur();
    jasmine.clock().tick(20);
    input.focus();
    jasmine.clock().tick(10);
    expect(service.calls.count()).toEqual(2);
    expect(service.calls.mostRecent().args[0]).toEqual({ searchtext: "book" });
    service.calls.mostRecent().args[1](results);
    service.calls.first().args[1]([{ displayName: "Stale" }]);
    var matches = document.getElementById("searchmatches");
    expect(matches.children.length).toEqual(1);
    expect(matches.textContent).toContain("Book");
  });

  it("should reuse completed results and keep a search running during a brief blur", function () {
    api.waitBeforeClose(20).start();
    input.focus();
    type("book");
    input.blur();
    jasmine.clock().tick(20);
    input.focus();
    jasmine.clock().tick(10);
    expect(service.calls.count()).toEqual(1);
    expect(document.getElementById("searchmatches").textContent).toContain("Book");
    service.and.stub();
    type("books");
    input.blur();
    jasmine.clock().tick(10);
    input.focus();
    jasmine.clock().tick(30);
    expect(service.calls.count()).toEqual(2);
    service.calls.mostRecent().args[1](results);
    expect(document.getElementById("searchmatches").textContent).toContain("Book");
  });

  describe("repeating searches after a filter change", function () {
    function filter(name) {
      return { displayName: name, options: [
        { fieldName: name, value: "a" }, { fieldName: name, value: "b" }
      ] };
    }

    beforeEach(function () {
      results = [filter("color"), filter("size")];
    });

    function choose(index, option) {
      var id = "result--" + index;
      press(id, "ArrowRight");
      press(id + "--filter--" + option, "Enter");
    }

    it("should not repeat searches unless configured", function () {
      api.start();
      type("book");
      choose(1, 1);
      jasmine.clock().tick(1000);
      expect(service.calls.count()).toEqual(1);
    });

    it("should accept a numeric string as the delay and keep repeat behavior on the menu", function () {
      var menu = api.waitBeforeRepeatedSearch("300").start();
      expect(menu.config.repeatSearch).toBeUndefined();
      expect(menu.repeatSearch).toEqual(jasmine.any(Function));
      type("book");
      choose(1, 1);
      jasmine.clock().tick(299);
      expect(service.calls.count()).toEqual(1);
      jasmine.clock().tick(1);
      expect(service.calls.count()).toEqual(2);
    });

    it("should keep repeats disabled for blank or invalid delays", function () {
      [null, undefined, false, "", "  ", "5ms", "-1", -1, Infinity, "Infinity", NaN].forEach(function (delay) {
        expect(api.waitBeforeRepeatedSearch(delay).config.waitBeforeRepeatedSearch).toBeNull();
      });
      expect(api.waitBeforeRepeatedSearch("0").config.waitBeforeRepeatedSearch).toEqual(0);
    });

    it("should close an open submenu and restore focus before replacing its parent row", function () {
      api.waitBeforeRepeatedSearch(20).start();
      type("book");
      choose(1, 1);
      press("result--2", "ArrowRight");
      expect(document.activeElement.id).toEqual("result--2--filter--1");
      service.and.stub();
      jasmine.clock().tick(20);
      expect(document.getElementById("searchfilteroptions").className).not.toContain("show");
      expect(document.getElementById("result--2")).toBeNull();
      expect(document.activeElement).toBe(input);
      jasmine.clock().tick(700);
      expect(document.getElementById("searchresults").className).toContain("show");
    });

    it("should resume a cancelled repeat with the selected filters on refocus", function () {
      api.waitBeforeClose(20).waitBeforeRepeatedSearch(50).start();
      type("book");
      choose(1, 2);
      document.activeElement.blur();
      jasmine.clock().tick(50);
      expect(service.calls.count()).toEqual(1);
      input.focus();
      jasmine.clock().tick(50);
      expect(service.calls.count()).toEqual(2);
      expect(service.calls.mostRecent().args[0]).toEqual({ searchtext: "book", color: "b" });
    });

    it("should wait for the last choice and include both filters", function () {
      api.waitBeforeRepeatedSearch(50).start();
      type("book");
      choose(1, 1);
      jasmine.clock().tick(40);
      choose(2, 2);
      jasmine.clock().tick(49);
      expect(service.calls.count()).toEqual(1);
      jasmine.clock().tick(1);
      expect(service.calls.count()).toEqual(2);
      expect(document.activeElement).toBe(input);
      expect(service.calls.mostRecent().args[0]).toEqual({ searchtext: "book", color: "a", size: "b" });
    });

    it("should preserve a changed default without triggering another search", function () {
      results[0]["default"] = [results[0].options[0]];
      api.waitBeforeRepeatedSearch(0).start();
      type("book");
      expect(service.calls.count()).toEqual(1);
      choose(1, 2);
      jasmine.clock().tick(100);
      expect(service.calls.count()).toEqual(2);
      expect(service.calls.mostRecent().args[0].color).toEqual("b");
      expect(JSON.parse(document.getElementById("filter--1--fields").textContent).value).toEqual("b");
    });

    it("should repeat only when deletion restores a changed default", function () {
      results[0]["default"] = [results[0].options[0]];
      api.waitBeforeRepeatedSearch(20).start();
      type("book");
      choose(1, 2);
      jasmine.clock().tick(20);
      expect(service.calls.mostRecent().args[0].color).toEqual("b");
      press("filter--1", "Delete");
      jasmine.clock().tick(20);
      expect(service.calls.count()).toEqual(3);
      expect(service.calls.mostRecent().args[0].color).toEqual("a");
      press("filter--1", "Backspace");
      jasmine.clock().tick(20);
      expect(service.calls.count()).toEqual(3);
    });

    it("should use the latest value, activation and removal of a filter", function () {
      api.waitBeforeRepeatedSearch(20).start();
      type("book");
      choose(1, 1);
      choose(1, 2);
      press("filter--1", " ");
      jasmine.clock().tick(20);
      expect(service.calls.mostRecent().args[0]).toEqual({ searchtext: "book" });
      press("filter--1", " ");
      jasmine.clock().tick(20);
      expect(service.calls.mostRecent().args[0].color).toEqual("b");
      press("filter--1", "Delete");
      jasmine.clock().tick(20);
      expect(service.calls.count()).toEqual(4);
      expect(service.calls.mostRecent().args[0]).toEqual({ searchtext: "book" });
    });

    it("should cancel a pending repeat when typing or clearing the input", function () {
      api.waitBeforeRepeatedSearch(50).start();
      type("book");
      choose(1, 1);
      type("books");
      jasmine.clock().tick(60);
      expect(service.calls.count()).toEqual(2);
      expect(service.calls.mostRecent().args[0].searchtext).toEqual("books");
      choose(1, 2);
      type("");
      jasmine.clock().tick(60);
      expect(service.calls.count()).toEqual(2);
    });

    it("should not reopen the menu after Escape or leaving the search area", function () {
      api.waitBeforeRepeatedSearch(1000).start();
      type("book");
      choose(1, 1);
      press("searchinputtext", "Escape");
      jasmine.clock().tick(1100);
      expect(service.calls.count()).toEqual(1);
      type("book");
      choose(1, 2);
      document.activeElement.blur();
      jasmine.clock().tick(1100);
      expect(service.calls.count()).toEqual(2);
      expect(document.getElementById("searchresults").className).not.toContain("show");
    });

    it("should ignore an older response arriving after a repeat", function () {
      api.waitBeforeRepeatedSearch(0).start();
      type("book");
      service.and.stub();
      choose(1, 1);
      jasmine.clock().tick(1);
      var first = service.calls.mostRecent().args[1];
      press("filter--1", "Delete");
      jasmine.clock().tick(1);
      service.calls.mostRecent().args[1]([{ displayName: "Current" }]);
      first([{ displayName: "Stale" }]);
      var matches = document.getElementById("searchmatches");
      expect(matches.children.length).toEqual(1);
      expect(matches.textContent).toContain("Current");
    });
  });

  function byId(id) {
    return document.getElementById(id);
  }

  function choices(name, values) {
    return { fieldName: name, displayName: name, options: values.map(function (value) {
      return { fieldName: name, displayName: name, value: value };
    }) };
  }

  function chooseFirst() {
    press("result--1", "ArrowRight");
    press("result--1--filter--1", "Enter");
  }

  describe("search progress", function () {
    beforeEach(function () {
      service.and.stub();
      api.start();
    });

    it("should only indicate requests in flight, ignoring stale responses", function () {
      type("book");
      var earlier = service.calls.mostRecent().args;
      expect(byId("searcharea").getAttribute("aria-busy")).toBe("true");
      type("books");
      earlier[1](results);
      earlier[2]("error", 500);
      expect(byId("searcharea").getAttribute("aria-busy")).toBe("true");
      service.calls.mostRecent().args[1]([]);
      expect(byId("searcharea").hasAttribute("aria-busy")).toBeFalse();
    });

    it("should clear progress on failure, clearing the query and Escape", function () {
      type("book");
      service.calls.mostRecent().args[2]("error", 500);
      expect(byId("searcharea").hasAttribute("aria-busy")).toBeFalse();
      type("books");
      type("");
      expect(byId("searcharea").hasAttribute("aria-busy")).toBeFalse();
      type("again");
      press("searchinputtext", "Escape");
      expect(byId("searcharea").hasAttribute("aria-busy")).toBeFalse();
    });

    it("should handle native input and keyup once, skipping text composition", function () {
      input.value = "coffee";
      input.dispatchEvent(new window.InputEvent("input", { isComposing: true }));
      jasmine.clock().tick(10);
      expect(service).not.toHaveBeenCalled();
      input.dispatchEvent(new window.InputEvent("input"));
      jasmine.clock().tick(10);
      expect(service.calls.count()).toBe(1);
      type("coffee");
      expect(service.calls.count()).toBe(1);
      input.value = "";
      input.dispatchEvent(new window.InputEvent("input"));
      expect(byId("searcharea").hasAttribute("aria-busy")).toBeFalse();
    });

    it("should discard a previous result if the next search was cancelled before its timer ran", function () {
      input.focus();
      type("book");
      service.calls.mostRecent().args[1](results);
      api.waitBeforeSearch(1000);
      input.value = "pen";
      input.dispatchEvent(new window.InputEvent("input"));
      input.blur();
      jasmine.clock().tick(700);
      input.focus();
      expect(byId("result--1")).toBeNull();
      jasmine.clock().tick(1000);
      expect(service.calls.count()).toBe(2);
      expect(service.calls.mostRecent().args[0].searchtext).toBe("pen");
    });

    it("should not show old results when a different query is cancelled on blur", function () {
      input.focus();
      type("book");
      service.calls.mostRecent().args[1](results);
      expect(byId("result--1").textContent).toContain("Book");
      type("pen");
      var cancelled = service.calls.mostRecent().args;
      input.blur();
      jasmine.clock().tick(700);
      expect(byId("searcharea").hasAttribute("aria-busy")).toBeFalse();
      input.focus();
      expect(byId("result--1")).toBeNull();
      jasmine.clock().tick(10);
      expect(service.calls.count()).toBe(3);
      expect(service.calls.mostRecent().args[0].searchtext).toBe("pen");
      cancelled[1](results);
      expect(byId("result--1")).toBeNull();
      service.calls.mostRecent().args[1]([{ displayName: "Pen" }]);
      cancelled[2]("late failure", 503);
      expect(byId("result--1").textContent).toContain("Pen");
    });

    it("should end progress without removing an error message or accepting a late success", function () {
      type("book");
      service.calls.mostRecent().args[1](results);
      type("pen");
      var request = service.calls.mostRecent().args;
      var matches = byId("searchmatches");
      expect(matches.children.length).toBe(0);
      var message = document.createElement("li");
      message.textContent = "Service unavailable";
      matches.appendChild(message);
      request[2]("error", 503);
      request[1](results);
      expect(byId("searcharea").hasAttribute("aria-busy")).toBeFalse();
      expect(byId("searchresults").className).toContain("show");
      expect(matches.textContent).toEqual("Service unavailable");
    });

    it("should stop progress even when the service throws", function () {
      service.and.throwError("offline");
      expect(function () { type("book"); }).toThrowError("offline");
      expect(byId("searcharea").hasAttribute("aria-busy")).toBeFalse();
    });
  });

  describe("result text", function () {
    it("should mark repeated literal matches without changing attributes or JSON", function () {
      byId("searchmatches").setAttribute("data-entry-template",
        '<a title="A+B">{{displayName}}</a> <em>a+b</em> <span hidden>a+b</span>');
      results[0].displayName = "a+b & A+B";
      api.highlightTag("mark").start();
      type("a+b");
      var item = byId("result--1");
      expect(item.querySelectorAll("mark").length).toBe(2);
      expect(item.querySelector("a").title).toBe("A+B");
      expect(item.querySelector("a").textContent).toBe("a+b & A+B");
      expect(JSON.parse(byId("result--1--fields").textContent)).toEqual(results[0]);
    });

    it("should not accept markup as the highlighting tag", function () {
      expect(api.config.highlightTag).toBe("");
      api.highlightTag("script").start();
      type("book");
      expect(byId("result--1").querySelector("script")).toBeNull();
    });

    it("should count whole characters and allow separate limits on a title and its label", function () {
      byId("searchmatches").setAttribute("data-entry-template",
        '<span title="{{value?limit=10}}">{{value?limit=2}}</span> {{value?limit=0}}');
      results[0].value = "A🌲BC";
      api.start();
      type("test");
      var label = byId("result--1").firstChild;
      expect(label.title).toBe("A🌲BC");
      expect(label.textContent).toBe("A🌲...");
      expect(label.nextSibling.nodeValue).toBe(" ...");
      expect(JSON.parse(byId("result--1--fields").textContent).value).toBe("A🌲BC");
    });

    it("should hide the entry data even when setAttribute ignores inline styles", function () {
      // IE 5–7 ignore the style attribute set this way.
      spyOn(window.Element.prototype, "setAttribute").and.callThrough()
        .withArgs("style", jasmine.any(String)).and.stub();
      results = [choices("color", ["blue", "red"])];
      api.start();
      type("book");
      expect(byId("result--1--fields").style.display).toBe("none");
      press("result--1", "ArrowRight");
      expect(byId("result--1--filter--1--fields").style.display).toBe("none");
      press("result--1--filter--1", "Enter");
      var fields = byId("filter--1--fields");
      expect(fields.style.display).toBe("none");
      expect(JSON.parse(fields.textContent)).toEqual(results[0].options[0]);
    });

    it("should keep hidden data when a limit cuts through markup in a submenu or filter", function () {
      var values = ['<em title="a">blue</em>', '<b title="b">red &amp; white</b>'];
      results = [choices("color", values)];
      byId("searchfilteroptionentries").setAttribute("data-entry-template", "{{value?limit=12}}");
      byId("searchfilters").setAttribute("data-entry-template", "{{value?limit=12}}");
      api.start();
      type("book");
      press("result--1", "ArrowRight");
      expect(JSON.parse(byId("result--1--filter--1--fields").textContent)).toEqual(results[0].options[0]);
      press("result--1--filter--1", "Enter");
      expect(JSON.parse(byId("filter--1--fields").textContent)).toEqual(results[0].options[0]);
      press("filter--1", "ArrowRight");
      press("filter--1--filter--2", "Enter");
      type("books");
      expect(service.calls.mostRecent().args[0].color).toBe(values[1]);
    });

    it("should not reopen a detail submenu from a delayed hover over a replaced result", function () {
      api.waitBeforeMouseOver(50).start();
      type("book");
      byId("result--1").dispatchEvent(new window.MouseEvent("mouseover"));
      type("books");
      jasmine.clock().tick(50);
      expect(byId("searchdetails").className).not.toContain("show");
    });

    it("should support nested summaries and details at the exact boundary", function () {
      byId("searchmatches").setAttribute("data-summary-template", "{{summaries[0].value?limit=4}}");
      byId("searchdetailentries").setAttribute("data-entry-template", "{{value?limit=3}}");
      results[0].summaries = [{ value: "Book" }];
      results[0].details = [{ value: "Read" }];
      api.highlightTag("em").start();
      type("book");
      expect(byId("result--1").querySelector("em").textContent).toBe("Book");
      press("result--1", "ArrowRight");
      expect(byId("searchdetailentries").firstChild.firstChild.nodeValue).toBe("Rea...");
    });
  });

  describe("direct filter actions", function () {
    beforeEach(function () {
      results = [choices("color", ["blue", "red"]), choices("size", ["S", "M"]), results[0]];
      api.hideSelectedFilters().filterActions();
    });

    it("should keep contiguous result ids and return a removed filter to its original position", function () {
      api.start();
      type("book");
      chooseFirst();
      expect(byId("searchmatches").children.length).toBe(2);
      expect(document.activeElement).toBe(byId("filter--1"));
      expect(byId("result--1").textContent).toContain("size");
      chooseFirst();
      expect(byId("searchmatches").children.length).toBe(1);
      byId("filter--1").querySelector("button:last-child").click();
      expect(byId("result--1").textContent).toContain("color");
      expect(byId("result--2").textContent).toContain("Book");
      expect(JSON.parse(byId("filter--1--fields").textContent).value).toBe("S");
      expect(document.activeElement).toBe(byId("filter--1"));
      press("filter--1", "Delete");
      expect(byId("searchmatches").children.length).toBe(3);
      expect(document.activeElement).toBe(input);
    });

    it("should not open the options when pressing a button or duplicate a disabled filter", function () {
      api.waitBeforeRepeatedSearch(0).filterActions({ enable: "On", disable: "Off" }).start();
      type("book");
      chooseFirst();
      var toggle = byId("filter--1").querySelector("button");
      expect(toggle.textContent).toBe("Off");
      toggle.dispatchEvent(new window.MouseEvent("mousedown", { bubbles: true }));
      toggle.dispatchEvent(new window.KeyboardEvent("keydown", { key: " ", bubbles: true }));
      toggle.click();
      jasmine.clock().tick(1);
      expect(byId("searchfilteroptions").className).not.toContain("show");
      expect(toggle.textContent).toBe("On");
      expect(service.calls.mostRecent().args[0].color).toBeUndefined();
      expect(byId("searchmatches").children.length).toBe(2);
      press("filter--1", " ");
      expect(toggle.textContent).toBe("Off");
      jasmine.clock().tick(1);
      expect(service.calls.mostRecent().args[0].color).toBe("blue");
    });

    it("should protect a default, allow a change and offer reset instead of removal", function () {
      results[0]["default"] = [results[0].options[0]];
      results.length = 1;
      api.waitBeforeRepeatedSearch(0).start();
      type("book");
      expect(byId("searchmatches").children.length).toBe(0);
      press("searchinputtext", "ArrowDown");
      expect(document.activeElement).toBe(byId("filter--1"));
      expect(byId("filter--1").querySelector("button")).toBeNull();
      press("filter--1", "ArrowRight");
      press("filter--1--filter--2", "Enter");
      var reset = byId("filter--1").querySelector("button:last-child");
      expect(reset.textContent).toBe("Reset");
      reset.click();
      jasmine.clock().tick(1);
      expect(service.calls.mostRecent().args[0].color).toBe("blue");
      expect(byId("filter--1").querySelector("button")).toBeNull();
    });

    it("should refresh hidden filter options without changing the selected value", function () {
      api.start();
      type("book");
      chooseFirst();
      results = [choices("color", ["green", "yellow"])];
      type("pen");
      expect(byId("searchmatches").children.length).toBe(0);
      expect(JSON.parse(byId("filter--1--fields").textContent).value).toBe("blue");
      press("filter--1", "ArrowRight");
      press("filter--1--filter--2", "Enter");
      type("pens");
      expect(service.calls.mostRecent().args[0].color).toBe("yellow");
    });

    it("should close stale options opened during a request and focus their selected filter", function () {
      api.start();
      type("book");
      chooseFirst();
      service.and.stub();
      type("pen");
      press("filter--1", "ArrowRight");
      expect(document.activeElement.id).toBe("filter--1--filter--1");
      service.calls.mostRecent().args[1]([choices("color", ["green", "yellow"])]);
      expect(byId("searchfilteroptions").className).not.toContain("show");
      expect(document.activeElement).toBe(byId("filter--1"));
      press("filter--1", "ArrowRight");
      press("filter--1--filter--2", "Enter");
      type("pens");
      expect(service.calls.mostRecent().args[0].color).toBe("yellow");
    });

    it("should keep a default reachable alongside fresh options when using Space", function () {
      results[0]["default"] = [results[0].options[0]];
      api.start();
      type("book");
      results = [choices("color", ["green"])];
      type("pen");
      press("filter--1", " ");
      expect(JSON.parse(byId("filter--1--filter--1--fields").textContent).value).toBe("blue");
      press("filter--1--filter--2", "Enter");
      expect(JSON.parse(byId("filter--1--fields").textContent).value).toBe("green");
      press("filter--1", "Delete");
      expect(JSON.parse(byId("filter--1--fields").textContent).value).toBe("blue");
    });

    it("should distinguish the same field name in different categories", function () {
      results = [choices("color", ["blue"]), choices("color", ["red"])];
      results[0].options[0].category = "book";
      results[1].options[0].category = "pen";
      api.start();
      type("test");
      chooseFirst();
      expect(byId("searchmatches").children.length).toBe(1);
      chooseFirst();
      expect(byId("searchfilters").children.length).toBe(2);
    });
  });

  describe("date ranges", function () {
    beforeEach(function () {
      results = [choices("bookingDate", [])];
      api.hideSelectedFilters().filterActions().waitBeforeRepeatedSearch(0);
    });

    it("should validate both bounds and send the inclusive interval as a single filter", function () {
      api.start();
      type("book");
      var inputs = byId("result--1").querySelectorAll("input");
      inputs[0].value = "2024-02-29";
      inputs[1].value = "2024-02-01";
      byId("result--1").querySelector("button").click();
      expect(byId("filter--1")).toBeNull();
      expect(byId("result--1").querySelector('[role="alert"]').textContent).toContain("valid");
      expect(document.activeElement).toBe(inputs[1]);
      inputs[1].value = "2024-03-01";
      inputs[1].dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      jasmine.clock().tick(1);
      expect(service.calls.mostRecent().args[0].bookingDate).toBe("2024-02-29/2024-03-01");
      expect(byId("result--1")).toBeNull();
      expect(byId("filter--1").querySelector("input").value).toBe("2024-02-29");
      byId("filter--1").querySelector(".filteractions button:last-child").click();
      expect(byId("result--1").querySelectorAll("input").length).toBe(2);
    });

    it("should let the user edit an applied range without duplicating controls", function () {
      api.start();
      type("book");
      function apply(id, from, to) {
        var inputs = byId(id).querySelectorAll("input");
        expect(inputs.length).toBe(2);
        inputs[0].value = from;
        inputs[1].value = to;
        byId(id).querySelector(".daterange button").click();
        jasmine.clock().tick(1);
      }
      apply("result--1", "2024-12-31", "2025-01-01");
      apply("filter--1", "2025-01-03", "2025-01-03");
      expect(service.calls.mostRecent().args[0].bookingDate).toBe("2025-01-03/2025-01-03");
      expect(byId("filter--1").querySelectorAll(".filteractions").length).toBe(1);
      expect(document.activeElement).toBe(byId("filter--1").querySelector("input"));
    });

    it("should keep custom editor IDs when removing a preceding filter", function () {
      results.unshift(choices("color", ["red"]));
      api.dateFilter(null, function (editor, field, apply) {
        var button = document.createElement("button");
        button.id = field.value ? "edit-range" : "add-range";
        button.onclick = function () { apply("2024-01-01", "2024-01-31"); };
        editor.appendChild(button);
        return button;
      }).start();
      type("book");
      chooseFirst();
      byId("add-range").click();
      var edit = byId("edit-range");
      press("filter--1", "Delete");
      expect(byId("edit-range")).toBe(edit);
      expect(JSON.parse(byId("filter--1--fields").textContent).value).toBe("2024-01-01/2024-01-31");
    });

    it("should allow a custom field and picker without accepting invalid dates", function () {
      results[0].fieldName = "posted";
      var setRange;
      api.dateFilter(function (field) { return field.fieldName === "posted"; }, function (editor, field, apply) {
        editor.textContent = field.value || "Pick";
        setRange = apply;
      }).start();
      type("book");
      expect(byId("result--1").firstChild.textContent).toBe("Pick");
      expect(setRange("2023-02-29", "2023-03-01")).toBeFalse();
      expect(setRange("", "2023-03-01")).toBeFalse();
      expect(setRange("2024-02-29", "2024-02-29")).toBeTrue();
      expect(byId("filter--1").firstChild.textContent).toBe("2024-02-29/2024-02-29");
    });

    it("should preserve date presets and enter the built-in editor from the keyboard", function () {
      results.push(choices("date", ["Today", "Yesterday"]));
      api.start();
      type("book");
      press("result--1", "ArrowRight");
      var start = byId("result--1").querySelector("input");
      expect(document.activeElement).toBe(start);
      start.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      expect(document.activeElement).toBe(byId("result--1"));
      expect(byId("result--2").querySelector("input")).toBeNull();
      press("result--2", "ArrowRight");
      press("result--2--filter--1", "Enter");
      expect(byId("filter--1").textContent).toContain("Today");
      expect(byId("filter--1").querySelector("input")).toBeNull();
    });

    it("should keep predefined intervals selectable after choosing one", function () {
      var intervals = ["2024-01-01/2024-01-31", "2024-02-01/2024-02-29"];
      results = [choices("bookingDate", intervals)];
      api.start();
      type("book");
      chooseFirst();
      expect(byId("filter--1").querySelector("input")).toBeNull();
      press("filter--1", "ArrowRight");
      press("filter--1--filter--2", "Enter");
      jasmine.clock().tick(1);
      expect(service.calls.mostRecent().args[0].bookingDate).toBe(intervals[1]);
    });

    it("should close another row's options when applying a date removes that row", function () {
      results.push(choices("color", ["blue", "red"]));
      api.waitBeforeRepeatedSearch(null).start();
      type("book");
      press("result--2", "ArrowRight");
      var inputs = byId("result--1").querySelectorAll("input");
      inputs[0].value = "2024-01-01";
      inputs[1].value = "2024-01-31";
      byId("result--1").querySelector("button").click();
      expect(byId("result--2")).toBeNull();
      expect(byId("searchfilteroptions").className).not.toContain("show");
      expect(document.activeElement).toBe(byId("filter--1").querySelector("input"));
    });

    it("should allow an ordinary list to opt out of date detection", function () {
      results = [choices("date", ["Today", "Yesterday"])];
      api.dateFilter(function () { return false; }).start();
      type("book");
      chooseFirst();
      expect(byId("filter--1").textContent).toContain("Today");
      expect(byId("filter--1").querySelector("input")).toBeNull();
    });
  });
});
