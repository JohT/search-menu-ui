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

    it("should ignore stale empty results and 404s when filters change for the same text", function () {
      api.waitBeforeRepeatedSearch(0).start();
      type("book");
      service.and.stub();
      choose(1, 1);
      jasmine.clock().tick(1);
      var filtered = service.calls.mostRecent().args;
      press("filter--1", "Delete");
      jasmine.clock().tick(1);
      var matches = document.getElementById("searchmatches");
      filtered[1]([]);
      expect(matches.children.length).toEqual(0);
      service.calls.mostRecent().args[1]([{ displayName: "Current" }]);
      filtered[2]("Not Found", 404);
      expect(matches.children.length).toEqual(1);
      expect(matches.textContent).toContain("Current");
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
});
