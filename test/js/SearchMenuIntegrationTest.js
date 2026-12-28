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

  it("should respect the document base and replace repeated URL variables", function () {
    document.head.innerHTML = '<base href="/catalog/">';
    expect(followLink("{{baseurl}}?host={{domain}}&src={{domain}}"))
      .toEqual("https://example.org:8443/catalog/?host=example.org:8443&src=example.org:8443");
  });
});
