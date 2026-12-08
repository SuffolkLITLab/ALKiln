const { expect } = require('chai');
const cheerio = require('cheerio');
const path = require('path');
const fs = require('fs');
const fg = require('fast-glob');
const { AxePuppeteer } = require('@axe-core/puppeteer');
const safe_filename = require("sanitize-filename");
// "en" is faster to import: https://github.com/faker-js/faker/issues/1114#issuecomment-1169532948
const faker = require('@faker-js/faker/locale/en').faker;

// Ours
const pdf_reader = require('./utils/pdf_reader');
const session_vars = require('./utils/session_vars');
const get_base_interview_url = require(`./docassemble/get_base_interview_url`);
const time = require('./utils/time');
const { waitForTimeout } = require('./utils/time');
const files = require('./utils/files' );
const da_api = require('./docassemble/docassemble_api_interface');
const wrapPromiseWithTimeout = require('./cucumber_8_shim');
const reports = require(`./utils/reports`);

let ordinal_to_integer = {
  only: 0, first: 0, second: 1, third: 2, fourth: 3, fifth: 4,
  sixth: 5, seventh: 6, eighth: 7, ninth: 8, tenth: 9,
  '1st': 0, '2nd': 1, '3rd': 2, '4th': 3, '5th': 4,
  '6th': 5, '7th': 6, '8th': 7, '9th': 8,'10th': 9,
};

let escape_regex = function( to_escape ) {
  // https://stackoverflow.com/a/3561711
  return to_escape.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
};

let get_original_row = function (row) {
  /* `row` might be a row, a source row, or an original row. */

  // Until we flatten row data a little, we need to find the `original` row, which has the flags
  let source_row = row.source || row;
  let original = source_row.original || source_row;
  return original;
}

let printable_var_value = function(row) {
  /* `row` might be a row, a source row, or an original row. */
  let original = get_original_row(row);
  if ( is_secret_var(original) ) {
    return original.flags.secret_name;
  }
  return row.value;
};

let is_secret_var = function(row) {
  /* `row` might be a row, a source row, or an original row. */
  let original = get_original_row(row);
  return original.flags !== undefined && original.flags.secret_name !== undefined;
};

let fromBase64 = function(base64_str) {
  /* Takes a base64 encoded string and returns it decoded.
   * Note that this can take strings with invalid base 64 characters,
   * but will change those characters to `/`s instead.
   */
  let buffer = Buffer.from( base64_str, 'base64' );
  return buffer.toString( `utf-8` );
}

let toBase64 = function ( utf8_str, exclude_padding=true) {
  /* Encoded a given string (@param utf8_str) in base64.
   * @param exclude_padding {boolean} - if true, strips off `=` characters
   *     that are added as padding while base64 encoding (docassemble doesn't
   *     include those characters, and uses the UTF-7 base64 encoding
   *     (RFC-2152)). For more details, see
   *     https://github.com/nodejs/node/issues/6107#issuecomment-207177131
   */
  if ( typeof( utf8_str ) !== `string`  ) {  // Prevent an error
    return `Will+Never+Match+Existing+DOM+Node==`;
  }
  let buffer = Buffer.from( utf8_str, 'utf-8' );
  let base64str = buffer.toString( `base64` )
  return exclude_padding ? base64str.replace(/=/g, '') : base64str;
}

let proxies_regex = /(\bx\.)|(\bx\[)|(\[[ijklmn]\])/g;
let da_base64_regex = /^[A-Za-z0-9+/]+$/;
let log = null;

module.exports = {
  trigger_not_needed_flag: `ALKiln: no trigger variable needed`,


  set_log: function ({ log_obj }) {
    log = log_obj;
  },

  getSafeScenarioBaseFilename: async function( scope, { scenario }) {
    /** Return a string that's safe to be a filename. Include the Scenario
    *    description and tags.
    */
    let filename = scenario.pickle.name;
    let safe_name = safe_filename( filename, { replacement: `_` });
    // Allow room for extensions, date, etc.
    let short_name = `${ safe_name }`.substring(0, 70);

    return short_name;
  },  // Ends scope.getSafeScenarioBaseFilename()

  // TODO: Does this need a name change? getSafeScenarioBasedFilename?
  getSafeScenarioFilename: async function( scope, options={ prefix: '' }) {
    /* Return a string that's safe to be a filename. Use a timestamp,
    *    a prefix the caller wants, and the base filename. We hope it can
    *    contain non-english characters too. We do not offer a suffix option
    *    because it may be cut off if the filename is too long.
    * 
    * @Examples
    * Return value possible formats
    * prefix-id-scenario_description-timestamp
    * id-scenario_description-timestamp
    * scenario_description-timestamp
    * 
    * @returns str
    */
    let name = options.prefix || '';

    // As long as it's not an empty string, add a separator between it and the rest of the name
    if ( name.length > 0 ) {
      name += `-`;
    }

    if ( scope.page ) {
      let { id } = await scope.examinePageID( scope, 'none to match' );
      let short_id = `${ id }`.substring(0, 20);
      name += `${ short_id }-`;
    }

    name += scope.base_filename;
    name += `-${ Date.now() }`;

    let safe_name = safe_filename( name, { replacement: `_` });
    return safe_name;
  },  // Ends scope.getSafeScenarioFilename()

  getA11yPath: async function( scope ) {
    // Get a unique path for a json file
    let { id } = await scope.examinePageID( scope, 'none to match' );
    let short_id = `${ id }`.substring(0, 20);
    // Need timestamp in case of a loop where the same page gets assessed for a11y multiple times
    let a11y_path = path.join( scope.paths.scenario, `aXe_failure-${ short_id }-${ Date.now() }.json` );
    return a11y_path;
  },

  getJSONFilename: async function( scope ) {
    // Get a unique path for a json file
    let { id } = await scope.examinePageID( scope, 'none to match' );
    let short_id = `${ id }`.substring(0, 20);
    let json_path = path.join( scope.paths.scenario, `json_for-${ short_id }-${ Date.now() }.json` );
    return json_path;
  },

  savePageJSONData: async function( scope ) {
    /** Save the JSON variables of the current page to a json file.
    *
    * @returns {Object} info Info about the result.
    * @returns {string} info.filename The name of the file that was saved.
    * @returns {Object} info.json The variables object.
    */
    let json_path = await scope.getJSONFilename( scope );
    // Get the data
    let json = await scope.getPageJSON( scope );
    // Save the data
    fs.writeFileSync( json_path, JSON.stringify( json, null, 2 ));
    return { json_path, json };
  },  // Ends scope.savePageJSONData()

  waitForShowIf: async function waitForShowIf(scope) {
    // If something might be hidden or shown, wait extra time to let it hide or show
    // I think `.$()` does not use a timeout
    let showif = await scope.page.$('.dashowif');
    if ( showif ) { await time.waitForTimeout( scope.showif_timeout ); }
  },

  waitForTab: async function waitForTab(scope, { tab_id }) {
    /**
     * @param { tab_id } the aria-labeledby text of the tab panel, which
     *   we use to query and wait for that tab panel to be shown.
     */
    // Implementation linked to https://github.com/SuffolkLITLab/docassemble-ALToolbox/blob/4aa1069389d2ca9cadb586f309dd73d791f081d1/docassemble/ALToolbox/misc.py#L127
    // I think `.$()` does not use a timeout
    if ( tab_id.length == 0) { return }
    // waiting for the transitionend event: https://stackoverflow.com/a/57955251/11416267
    await scope.page.evaluate((element_query) => {
      return new Promise((resolve) => {
        const elem = document.querySelector(element_query); 
        // Taken from jQuery: https://stackoverflow.com/a/33456469/11416267
        const is_visible = !!( elem.offsetWidth || elem.offsetHeight || elem.getClientRects().length );
        if (!is_visible) {
          const onEnd = function() {
            elem.removeEventListener('transitionend', onEnd);
            resolve();
          };
          elem.addEventListener('transitionend', onEnd); 
        } else {
          resolve();
        }
      });
    }, `div[aria-labelledby="${ tab_id }"]`);
  },

  afterStep: async function afterStep(scope, options = {waitForShowIf: false, navigated: false, waitForTimeout: 0}) {
    /** Common things to do after a step, including take care of errors.
     *    `waitForShowIf` is automatically `false` for observation/non-interactive steps, etc.
     *
     *    TODO: discuss splitting into `afterField` and `afterStep` or something. Or just change name
     *    TODO: Update to latest cucumberjs, which has `AfterStep`
     *    Discuss: Move system error detection to afterStep()?
     */

    if ( scope.page ) {
      // Use a while loop until the below does not error with `Error: Execution context was destroyed`
      // Temporary fix for race condition. See https://github.com/plocket/docassemble-cucumber/issues/190
      let error_id_elem;
      while ( true ) {
        try {
          // Waiting for `page` to exist. '#da-retry' does not need to exist, it's incidental at this point.
          // If this doesn't throw an error, then the page exists and the result is valid.
          error_id_elem = await scope.page.$('#da-retry');
          break;
        } catch ( err ) {}
      }

      // If there's a system error, throw it
      if ( error_id_elem ) {
        let error_elem = await scope.page.$('blockquote')
        let error_text_prop = await error_elem.getProperty( 'textContent' );
        let system_error_text = await error_text_prop.jsonValue();

        let rpt_msg = reports.addToReport(scope, { type: `error`, code: `ALK0101`, value: system_error_text });
        throw Error( rpt_msg );
      };

      // Wait for elements that might get revealed
      if ( options.waitForShowIf ) { await scope.waitForShowIf( scope ); }
    }  // ends if scope.page

    if ( options.navigated ) {
      // Reset navigation (TODO: discuss use for observational steps)
      // TODO: Consider `daPageLoad` event
      scope.navigated = true;
      // Allow screenshots of the next page (may have been disabled in order to hide secret values)
      scope.disable_error_screenshot = false;
    } else {
      scope.navigated = false;
    }
    
    // Plain old waiting. Here to avoid doing this in each individual place
    if ( options.waitForTimeout ) { await time.waitForTimeout( options.waitForTimeout ); }
  },  // Ends afterStep

  tapElementAndNavigate: async function(scope, {
    elem,
    post_nav_handlers=null,
    waitForTimeout=null
  }) {
    /** 
     * Tap a given element and expect successful navigation. Can tap action
     *   button, link, continue button, etc. Unfortunately, we need more ways to
     *   detect navigation. Ideas for detecting navigation:
     *   https://github.com/SuffolkLITLab/ALKiln/issues/229.
     * 
     * @param {Object} scope - Tests state object
     * @param {Object} kwargs - Named arguments
     * @param {ElementHandle} kwargs.elem - Valid puppeteer element handle
     * @param {int} [kwargs.waitForTimeout] - Max seconds before timing out
     * @param {[function]} [kwargs.post_nav_handlers] - Functions to handle page
     *     errors like system errors or invalid answers' markers
     * 
     * @returns {Object} kwrvs - Named return values
     * @returns {bool} kwrvs.was_found - True if the check found any errors
     * @returns {bool} kwrvs.ok - False if the check found any errors. Discuss:
     *   Should we only use `ok` for internal errors?
     * @param {user|system} kwrvs.type - "user" with invalid answers, "system"
     *   with da or AL server errors
     * @param {[ElementHandle]} kwrvs.error_handles - List of puppeteer element
     *   handles the check found. There can be multiple invalid answer elems.
     * */
    await scope.log_and_update_if_new_page_id( scope );
  
    // TODO: We sometimes log multiple error messages for an error because we're
    //   logging at multiple levels. Can we refactor to log them just once?

    let { id: initial_id } = await scope.examinePageID( scope, 'none to match' );
    let error_data = await scope.checkForErrors( scope );
    // Saves a lot of time in cases where we must otherwise wait for timeout
    await scope.throw_on_system_error( scope, { error_data, id: initial_id });

    let start_url = await scope.page.url();  // for navigation detection later

    await scope.tapElementAndStayOnPage(scope, {
      elem,
      promise_returners: [
        () => { return scope.nav_race(scope, {}).result; },
        () => { return elem.evaluate( (el) => { return el.click(); }) },
      ]
    });

    let navigated = false;
    ({ error_data, navigated } = await scope.wait_until_continued( scope, {
        url: start_url, id: initial_id, post_nav_handlers
    }));

    // If navigation, wait for 200ms to let things finish loading and moving
    if ( navigated ) { waitForTimeout ??= 200; }
    await scope.afterStep( scope, {
      waitForTimeout: waitForTimeout, navigated,
    });
    return error_data;
  },  // Ends scope.tapElementAndNavigate()

  nav_race: function(scope, opts={}) {
    /**
     * Return a Promise for a race that detects which, if any, navigation result
     * a navigation had.
     * 
     * Warning: Unable to effectively add event listener for `daPageLoad`. Gets
     * overwritten on every page load.
     * 
     * @returns
     *   { obj }
     *     ok { bool } - True if no unexpected errors
     *     messages {[ str ]} - Any error or info messages
     *     errors {[ Error ]} - Any Errors that happened
     *     result { Promise } with result of { obj } - HTTP response or other data
     *     aborters {[ obj ]} - Abort signals for all the Promises involved
     * */
    let ok, messages, errors;
    let aborters = [];

    let result = Promise.race([
      scope.page.waitForNavigation({ waitUntil: 'domcontentloaded' }),
    ]);

    return { result, aborters, ok, messages, errors, };
  },  // Ends scope.nav_race()

  tapElementAndStayOnPage: async function(scope, { elem, promise_returners=null }) {
    /** Tap a given element, detect navigation, and do appropriate related things.
     * 
     * @param elem { obj } - element to tap
     * @param promise_returners {[ func -> Promise ]} - list of functions that
     *     return promises
    */
    await scope.guard_against_missing_tap_element(scope, { elem });

    // Get the text on the button or link for a potential error message later
    let tapperText = await (await elem.getProperty('textContent')).jsonValue();

    let click_promises = null;
    if ( promise_returners ) {
      click_promises = Promise.all(promise_returners.map( pr_ret => pr_ret() ));
    } else {
      click_promises = elem.click();
    }
    
    // TODO: implement and use scope.handle_possible_timeout()
    try {
      // Server error loads page, so keeping things shorter by not looking
      // for that text too. Also, puppeteer will ensure proper timeout.
      await Promise.race([
        click_promises,
        // This is meant to detect user-visible da or AL alerts/errors,
        // not breaking errors in the testing code.
        // No need for aborters since puppeteer has its own timeout

        // If this accidentally navigates, these will detect that the page has
        //   navigated.
        // Discuss: Is intention to stay on this page? So throw on navigation?
        
        // Discuss: `validation code` message can be on a page even after user fixed
        //   values. Always dismiss `validation code` before trying to continue? Or
        //   just detect navigation through requests and responses, which we need to
        //   switch to anyway.
        // TODO: Do we need to check these elements' bounding boxes first since
        //   puppeteer doesn't recognize if parents are hidden?
        scope.page.waitForSelector(`#daflash .alert-danger`, { visible: true }),
        scope.page.waitForSelector('.da-has-error', { visible: true }),
      ]);
    } catch ( error ) {
      if ( error.name === `TimeoutError` ) {
        // TODO: Discuss - this is a navigation timeout even though the tap shouldn't navigate
        let non_reload_report_msg = `After ALKiln tapped "${ tapperText }" it took too long to detect a change on the page.`;
        await scope.handle_page_timeout_error( scope, { non_reload_report_data: {
          code: `ALK0103`,
          message: non_reload_report_msg,
        }, error });
      } else {
        // Throw any non-timeout error
        let err_msg = `An error occurred when ALKiln tried to tap "${ tapperText }".`
        let rpt_msg = reports.addToReport( scope, { type: `error`, code: `ALK0104`, value: [ err_msg, error ].join(`\n`) });
        throw Error( rpt_msg );
      }  // ends if error is timeout error

    }  // ends try/catch
  },  // Ends scope.tapElementAndStayOnPage()

  guard_against_missing_tap_element: async function(scope, { elem }) {
    /** Handle the error message for a missing tap element, if it's missing. */
    let msg = `Cannot find the element to tap.`;
    if ( !elem ) { reports.addToReport(scope, { type: `error`, code: `ALK0102`, value: msg }); }
    expect( elem, msg ).to.exist;
    return elem;
  },

  // Handle server reload errors
  server_statuses: [],
  server_check_interval_ms: 1 * 1000,
  stop_tracking_server_status: false,
  track_server_status: async function( scope ) {
    /** Updates server_statuses list by checking if server is responding until,
    *    eventually, it is told to stop. */
    let server_check_start_time = Date.now();

    while ( !scope.stop_tracking_server_status ) {
      // This code assumes a reasonable response time would be n seconds if the
      // server is up and that a server reload/restart won't take less than n seconds.
      // Also, it's non-blocking, so it doesn't slow down tests
      let is_up = await da_api.is_server_responding({ timeout: scope.server_check_interval_ms });
      // Add status to the beginning of the list to make truncating easier
      scope.server_statuses.unshift( is_up );

      // Ensure we wait longer if a full second hasn't yet passed
      let ms_passed = Date.now() - server_check_start_time;
      // Use Math.max to ensure no negative numbers
      let ms_remaining = Math.max( 0, scope.server_check_interval_ms - ms_passed );
      await time.waitForTimeout( ms_remaining );
      // Prepare for next check
      server_check_start_time = Date.now()

      // To make it easier to check past server statuses, remove defunct server statuses
      let max_length = Math.round( scope.timeout/scope.server_check_interval_ms );
      // Trying to extract more items than the actual length is ok
      scope.server_statuses = scope.server_statuses.slice( 0, max_length );
    }  // ends while !scope.stop_tracking_server_status
    
  },  // Ends scope.track_server_status()

  did_server_reload: async function( scope ) {
    return scope.server_statuses.includes( false );
  },  // Ends scope.did_server_reload()

  // handle_possible_timeout: async function( scope, {
  //   promise: ,
  //   non_timeout_msg: ,
  //   normal_timeout_msg: ,
  //   actual_error: ,
  // }) {},  // Ends scope.handle_possible_timeout()

  handle_page_timeout_error: async function( scope, { non_reload_report_data, error } ) {
    /* For a page timeout error, handles server reload vs. other timeout errors
    
    @param options.non_reload_report_data { str } Non-reload message to add to
        the report as an error.
    @param options.error { object | str } Error to throw. It can be the actual
        error object or a string that will show up as a message in the error.
    */
    // If the server was reloading during that time, wait for the server to
    // respond again so the next test has a better chance of passing. Then
    // throw an error. The command-line script will re-try the Scenario after.
    let server_reloaded_during_interval = await scope.did_server_reload( scope );
    if ( server_reloaded_during_interval ) {
      // Wait for the server to reload just to make sure the next test
      // doesn't also fail because of this same server reload.
      await scope.get_server_reload_promise( scope );
    } else {
      // Otherwise just throw the error
      reports.addToReport( scope, {
        type: `error`,
        code: non_reload_report_data.code,
        value: non_reload_report_data.message });
      throw error;
    }
  },  // Ends scope.handle_page_timeout_error()

  get_server_reload_promise: async function( scope ) {
    /** If the promise already exists in state, return it because it can
    *    be used anywhere with `await`. Otherwise, make the promise, store
    *    it in state, and return that.
    */
    if ( scope.server_reload_promise !== null ) {
      // Return the existing promise of the func that will check on reloading the server
      return scope.server_reload_promise

    } else {
      // Create and return the promise of the func that will check on reloading the server
      scope.server_reload_promise = scope.wait_for_server_response( scope );
      return scope.server_reload_promise;
    }
  },  // Ends scope.get_server_reload_promise()

  wait_for_server_response: async function( scope ) {
    /** Wait for the server to respond using a multiple of scope.timeout
    *    (or a custom timeout?) so the tests don't fail just because the
    *    server isn't responding. Should this take an argument of an amount
    *    of time to check or just assume we're using scope.timeout?
    *
    * This should only be called if the server failed to respond at some point.
    * 
    * This currently assumes we're either using scope.timeout as basis for
    * the amount of time in which to detect a finished reload or that
    * there's a test input that defines a different timeout.
    */
    
    let ms_till_server_timeout;
    if ( session_vars.get_server_reload_timeout() !== null ) {
      // Should we require the expected value to be seconds instead of ms?
      ms_till_server_timeout = parseInt( session_vars.get_server_reload_timeout() );
    } else {
      // Default server timeout will always be based on scope.timeout even if it changes
      ms_till_server_timeout = 5 * scope.timeout;
    }

    let throw_after_server_reloads = async function () {

      // Continue waiting until server has responded or until it's taken too long
      let time_accumulator = 0;
      let max = ms_till_server_timeout/scope.server_check_interval_ms

      while ( scope.server_statuses[0] !== true && time_accumulator < max ) {
        await time.waitForTimeout( scope.server_check_interval_ms );
        time_accumulator += 1;
      }

      // If the server hasn't responded yet even now, let the developer know
      if ( time_accumulator >= max ) {
        let timeout_message = `The server took longer than `
          + `${ Math.round( ms_till_server_timeout/1000 ) } seconds to respond. `
          + `If the server was just reloading and needed more time, try setting the `
          + `"SERVER_RELOAD_TIMEOUT_SECONDS" GitHub secret to a longer amount of time.`
        reports.addToReport( scope, { type: `error`, code: `ALK0105`, value: timeout_message });
      }

      // Once server has responded, throw an error to end the test. After the first
      // failure, the whole Scenario should retry because of command line flag. Hopefully
      // it'll get through the next time. We considered trying to redo the input on the
      // page instead of re-doing the whole test, but that wouldn't work - we don't
      // know how many Steps to back to do that and we can't redo Steps anyway.
      await scope.throw_server_was_reloading_error( scope )
    };

    await throw_after_server_reloads();

  },  // Ends scope.wait_for_server_response()

  throw_server_was_reloading_error: async function( scope ) {//, { server_timeout_id, timeout_message } ) {
    /* Throw the server reload error with appropriate side effects. */
    let reload_failure_msg = `The test was unable to continue because it `
      + `took too long to reach the server. ALKiln will try this Scenario a total of `
      + `2 times. A full error will be printed for the second attempt.`;
    reports.addToReport( scope, { type: `error`, code: `ALK0106`, value: reload_failure_msg });
    // clearTimeout( server_timeout_id );
    throw( reload_failure_msg );
  },  // Ends scope.throw_server_was_reloading_error()

  detectDownloadComplete: async function detectDownloadComplete(scope, endTime) {
    /* Resolve if a download flag has changed. Timeout after a bit less than
    *    the global permitted timeout
    * 
    * TODO: Properly wait for download to complete. See 
    * https://github.com/SuffolkLITLab/ALKiln/issues/492 and
    * https://stackoverflow.com/a/56951024 and
    * https://github.com/puppeteer/puppeteer/issues/4676 and
    * https://github.com/puppeteer/puppeteer/issues/299 and
    */

    // If file has finished downloading
    if ( scope.downloadComplete ) {
      // reset the flag and resolve
      scope.downloadComplete = false;
      return true;
    }

    // Stop/resolve if too much time has passed
    let expirationTime = scope.timeout - 200;  // ms
    if ( !endTime ) { endTime = new Date((new Date()).getTime() + expirationTime); }
    let diff = endTime.getTime() - Date.now();
    if ( diff <= 0 ) { return false; }

    // If time hasn't expired, wait and then check again
    await time.waitForTimeout( 100 );
    await scope.detectDownloadComplete(scope, endTime);

    return false;
  },

  // ⚠️ Any selectors I find seem somewhat precarious.
  continue_button_selector_da_v_1_9_n_and_earlier: `fieldset.da-field-buttons button[type="submit"].btn-primary`,
  continue_button_selector_da_v_1_10_n_and_later: `button[type="submit"]#da-continue-button`,
  continue_button_selector_backup_da_v_1_9_n_and_earlier: `.da-fieldset.da-field-buttons button[type="submit"].btn-primary`,
  // Discuss: Use only the broadest selector or keep these first 2 as well?
  signature_cont_btn_selector_da_v_1_9_n_and_earlier: `fieldset .dasigsave`,
  signature_cont_btn_selector_backup_da_v_1_9_n_and_earlier: `.da-fieldset .dasigsave`,
  // ⚠️ docassemble >= 1.10.n, 2 signature page continue buttons. One visible on
  //   wide screen, one visible on narrow screen. We need to get the visible
  //   one, but puppeteer v22.15.0 doesn't recognize an element with a hidden
  //   ancestor as invisible, so we need to get both `.dasigsave` and test for
  //   visibility with the bounding box for now.
  signature_cont_btn_selector_da_v_1_10_n_and_later: `.dasigsave`,
  continue: async function ( scope, { post_nav_handlers=null }={}) {
    /**
     * Presses whatever button it finds that might lead to the next page.
     * 
     * @param {Object} scope - Tests state object
     * @param {Object} obj - Named arguments
     * @param {[function]} [obj.post_nav_handlers] - Functions to handle page
     *     errors like system errors or invalid answers' markers
     * 
     * @returns {Object} obj - Named return values
     * @returns {bool} obj.was_found - True if the check found any errors
     * @returns {bool} obj.ok - False if the check found any errors. Discuss:
     *   Should we only use `ok` for internal errors?
     * @param {user|system} obj.type - "user" with invalid answers, "system"
     *   with da or AL server errors
     * @param {[ElementHandle]} obj.error_handles - List of puppeteer element
     *   handles the check found. There can be multiple invalid answer elems.
     * */
    await scope.log_and_update_if_new_page_id( scope );

    let elem_lists = [
      // non-signature pages (these are the most consistent ways)
      await scope.page.$$(scope.continue_button_selector_da_v_1_9_n_and_earlier, { visible: true }),
      await scope.page.$$(scope.continue_button_selector_da_v_1_10_n_and_later, { visible: true }),
      await scope.page.$$(scope.continue_button_selector_backup_da_v_1_9_n_and_earlier, { visible: true }),
      // signature pages
      await scope.page.$$(scope.signature_cont_btn_selector_da_v_1_9_n_and_earlier, { visible: true }),
      await scope.page.$$(scope.signature_cont_btn_selector_backup_da_v_1_9_n_and_earlier, { visible: true }),
      // Two possible buttons if `visible: true` doesn't work
      await scope.page.$$(scope.signature_cont_btn_selector_da_v_1_10_n_and_later, { visible: true }),
    ];

    // ⚠️ Avoid whichever `.dasigsave` button is hidden on signature screens. We
    //   must do this ourselves because puppeteer v22.15.0 doesn't seem to
    //   recognize when an ancestor of an element is `display: none`.
    let continue_button = null;
    for ( let possible_cont_buttons of elem_lists ) {
      let found = false;
      for ( let possible_cont_button of possible_cont_buttons ) {
        let bounding_box = await possible_cont_button.boundingBox();
        if ( bounding_box?.height !== 0 && bounding_box?.width !== 0) {
          continue_button = possible_cont_button;
          found = true;
          break;
        }
      }
      if ( found ) { break; }
    }

    // Waits for navigation or user error
    let error_data = await scope.tapElementAndNavigate( scope, {
      elem: continue_button, post_nav_handlers
    });
    return error_data;
  },  // Ends scope.continue()

  continue_exists: async function ( scope ) {
    /** Return true if a button that will allow continuing appears
    *    on this page. Otherwise return false. */

    // Will only find this with "Continue buttons":
    // * An actual continue button that doesn't set a variable
    //   <button class="btn btn-da btn-primary" type="submit">Continue</button>
    // * One that sets a variable:
    //   <button type="submit" class="btn btn-da btn-primary" name="Zm9v" value="True">Continue</button>
    // It will not find event screen `buttons:`, like an exit button or a restart button
    // <button type="submit" class="btn btn-da btn-danger" name="X211bHRpcGxlX2Nob2ljZQ" value="0">exit</button>
    // ⚠️ `buttons:` can be used in question blocks as choices

    // Multiple matches not needed. We're just checking for presence.
    let regular = await scope.page.$(scope.continue_button_selector_da_v_1_9_n_and_earlier, { visible: true });
    let regular_da_v_1_10_x = await scope.page.$(scope.continue_button_selector_da_v_1_10_n_and_later, { visible: true });
    let regular_backup = await scope.page.$(scope.continue_button_selector_backup_da_v_1_9_n_and_earlier, { visible: true });

    let signature = await scope.page.$(scope.signature_cont_btn_selector_da_v_1_9_n_and_earlier, { visible: true });
    let signature_backup = await scope.page.$(scope.signature_cont_btn_selector_backup_da_v_1_9_n_and_earlier, { visible: true });
    let signature_da_v_1_10_x = await scope.page.$(scope.signature_cont_btn_selector_da_v_1_10_n_and_later, { visible: true });

    return regular !== null || regular_da_v_1_10_x !== null || regular_backup !== null || signature !== null || signature_backup !== null || signature_da_v_1_10_x !== null;
  },  // Ends scope.continue_exists()

  tapTab: async function ( scope, tab_id ) {
    let elem = await scope.page.$(`#${tab_id}`); 
    let error_msg = `Couldn't find the tab with id "#${tab_id}" on the page, is there a typo?`;
    if ( !elem ) {
      reports.addToReport(scope, { type: `error`, code: `ALK0107`, value: error_msg });
    }
    expect( elem, error_msg ).to.exist;
    await scope.tapElementAndStayOnPage(scope, { elem });
    await scope.waitForTab( scope, { tab_id });
  },

  checkForA11y: async function ( scope ) {
    /** Return if there were any violations and the file containing aXe output with more details of the checks */
    // Discuss: What problem was the page id solving? When was there a mismatch?
    let { id } = await scope.examinePageID( scope, 'none to match' );
    if ( scope.page_id !== id ) {
      reports.addToReport(scope, { type: `page_id info`, code: `ALK0108`, value: `${ id }`, });
      scope.page_id = id;
    }
    const axe = new AxePuppeteer(scope.page);
    axe.options({
      runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"],
      resultTypes: ['violations', 'incomplete']
    });
    let axe_result = await axe.analyze();
    axe_result.page_id = scope.page_id;
    axe_result.passes_ids = axe_result.passes.map(pass_obj => pass_obj.id);
    axe_result.inapplicable_ids = axe_result.inapplicable.map(inapp_obj => inapp_obj.id);
    axe_result.passes = [];
    axe_result.inapplicable = [];

    let axe_path = null;
    const passed = axe_result.violations.length == 0;
    if (!passed) {
      axe_path = await scope.getA11yPath( scope );
      fs.writeFileSync( axe_path, JSON.stringify( axe_result, null, 2 ));
      let msg = `Found potential accessibility issues on the ${ scope.page_id } screen. Details in ${ axe_path }.`;
      reports.addToReport( scope, { type: `error`, code: `ALK0109`, value: msg });
    } else {
      reports.addToReport(scope, { type: `row info`, code: `ALK0110`, value: `Accessibility on ${ scope.page_id } passed!`})
    }
    return {
      passed: axe_result.violations.length == 0,
      axe_filepath: axe_path
    };
  },

  tapSelectorToNavigate: async function ( scope, selector, waitForTimeout ) {
    /**
     * Taps an element matching the selector string, expecting to navigate.
     * 
     * @param {Object} scope - Tests state object
     * @param {str} selector - Selector of the element to tap
     * @param {int} waitForTimeout - Max seconds before timing out
     * 
     * @returns {Object} obj - Named return values
     * @returns {bool} obj.was_found - True if the check found any errors
     * @returns {bool} obj.ok - False if the check found any errors. Discuss:
     *   Should we only use `ok` for internal errors?
     * @param {user|system} obj.type - "user" with invalid answers, "system"
     *   with da or AL server errors
     * @param {[ElementHandle]} obj.error_handles - List of puppeteer element
     *   handles the check found. There can be multiple invalid answer elems.
     * */
    let elem = await scope.page.$(`${ selector }`);
    let error_msg = `Couldn't find "${ selector }" on the page. Is there a typo?`;
    if ( !elem ) {
      reports.addToReport(scope, { type: `error`, code: `ALK0111`, value: error_msg });
    }
    expect( elem, error_msg ).to.exist;
    let error_data = await scope.tapElementAndNavigate( scope, { elem, waitForTimeout });
    return error_data;
  },

  tapSelectorAndStay: async function ( scope, { selector }) {
    let elem = await scope.page.$(`${ selector }`);
    let error_msg = `Couldn't find "${ selector }" on the page, is there a typo?`;
    if ( !elem ) {
      reports.addToReport(scope, { type: `error`, code: `ALK0112`, value: error_msg });
    }
    expect( elem, error_msg ).to.exist;
    await scope.tapElementAndStayOnPage(scope, { elem });
    await scope.afterStep(scope, { waitForShowIf: false, navigated: false, waitForTimeout: 0 });
  },

  load: async function ( scope, file_name ) {
    /* Try to load the page. Should we also pass a `timeout` arg or just
    *    use scope.timeout? */

    let interview_url = null;
    // If the file is already a full url, just use that arbitrary url
    if ( /^http/.test( file_name ) ) {
      interview_url = file_name;

    // If the filename is not a full url
    } else {
      // If the filename is just the name of the interview without `.yml`, add `.yml` to the end
      if ( !file_name.includes('.yml') ) { file_name = `${ file_name }.yml` }
      // Otherwise, the filename might have url args, so leave it alone

      // Add the server address to the filename
      let base_url = await get_base_interview_url();
      interview_url = `${ base_url }${ file_name }`;
    }

    reports.addToReport(scope, {
      code: `ALK0113`,
      type: `row info`,
      value: `Trying to load the interview at "${ interview_url }"`
    });

    if ( !scope.page ) { scope.page = await scope.browser.newPage(); }

    // TODO: implement and use scope.handle_possible_timeout()
    try {

      await scope.page.goto(interview_url, { waitUntil: 'domcontentloaded', timeout: scope.timeout });
      // Get interview session values, if possible, so we can delete the session later
      let interview_vars = await scope.page.evaluate(async function() {
        try {
          // won't exist on non-da interview pages
          return await get_interview_variables();
        } catch (error) {
          return null;
        }
      });
      scope.set_interview_session_data( scope, { vars: interview_vars });

    } catch ( error ) {

      // If the page didn't load because it took to long to load
      if ( error.name === `TimeoutError` ) {

        let non_reload_report_msg = `Timeout error occurred when ALKiln tried to go to the interview at ${ interview_url }`;
        await scope.handle_page_timeout_error( scope, { non_reload_report_data: {
          code: `ALK0114`,
          message: non_reload_report_msg,
        }, error });
        // TODO: Should this throw to avoid multiple error messages?

      // If the page didn't load because of any other reason
      } else {

        // Throw any non-timeout error
        reports.addToReport( scope, {
          type: `error`,
          code: `ALK0115`,
          value: `Error occurred when ALKiln tried to go to the interview at ${ interview_url }`
        });
        throw( error );
      }  // ends if error is timeout error

    }  // ends try/catch

    let load_result = await scope.getLoadData( scope );
    // da page invalidation errors or timeout will show an error to the developer at the end
    if ( load_result.error ) {
      reports.addToReport(scope, {
        type: `error`,
        code: `ALK0116`,
        value: `On final attempt to load interview at "${ interview_url }", got "${ load_result.error }"`
      });
      expect( load_result.error ).to.equal( '' );
    } else {
      reports.addToReport(scope, { type: `row info`, code: `ALK0117`, value: `Successfully found the interview` });
    }

    return scope.page;
  },  // Ends scope.load()

  set_interview_session_data: function ( scope, { vars = null }) {
    /** Sets this interview's session data for this scenario if it doesn't
     *    already exist.
     * 
     * Discuss: Keep a record of insertion order of .interviews uids so we can
     *   tell which interview is most recent and the order in which interviews
     *   were visited.
     * 
     * TODO: If we don't already, when deleting interviews, use
     *   scenario.interviews to get the relevant uids instead of just the most
     *   recent uid? Multiple tests may be running.
     *
     * @returns final_vars { object | null }
     * @returns final_vars.i { str } File path of interview
     * @returns final_vars.uid { str } UID of interview
     * */
    if ( vars && vars.i ) {
      let scenario = scope.scenarios.get( scope.scenario_id );
      if ( !scenario.interviews ) { scenario.interviews = {}; }
      if ( !scenario.interviews[ vars.uid ] ) {
        scenario.interviews[ vars.uid ] = vars;
        log.debug({ code: `ALK0185`, context: `session_id_etc` },
          `Saved new interview data. File path: ${ vars.i }. Session id: ${ vars.uid }.`
        );
      } else {
        log.debug({ code: `ALK0186`, context: `session_id_etc` },
          `Interview data already existed. File path: ${ vars.i }. Session id: ${ vars.uid }.`
        );
      }
      return vars;
    } else {
      log.debug({ code: `ALK0187`, context: `session_id_etc` },
        `Found no interview data.`
      );
      return null;
    }
  },  // Ends scope.set_interview_session_data()

  getLoadData: async function ( scope ) {
    /* Return elements that could load on the page, like #daMainQuestion
    * and #da-retry. If there's a system error on the page, return its main text.
    * 
    * If server isn't loaded yet, it should get the browser timeout error,
    * which won't match those selectors and this will timeout and error. */
    let result = { error: ``, elem: null };

    // Wait for at least one of these to appear
    let winner = await Promise.race([
      // Signature page
      scope.page.waitForSelector( `#dasigpage`, { timeout: scope.timeout }),
      // Any other valid page
      scope.page.waitForSelector( `#daMainQuestion`, { timeout: scope.timeout }),
      scope.page.waitForSelector( `#da-retry`, { timeout: scope.timeout }),
    ]).catch( function ( error ) {
      // With any error in here, stop execution of the test

      // If none of them appear before this times out
      if ( error.name.includes(`TimeoutError`) ) {

        result.error = `ALKiln could not find any interview question page with the given information`;
        return result;

      // or if they cause some other kind of error
      } else {
        reports.addToReport(scope, {
          type: `error`,
          code: `ALK0118`,
          value: `ALKiln got an error when it tried to load the interview page.`,
          data: error
        });
        throw error;
      }  // ends if error.name.includes(`TimeoutError`)
    });  // ends Promise.race()

    result.elem = winner;

    // If a page was loaded, but there's a specific type of error on the page
    // throw an error
    let error_id_elem = await scope.page.$( `#da-retry` );
    if ( error_id_elem ) {

      // If it's a specific type of error, we can show the developer its text
      let error_elem = await scope.page.$( `blockquote` );
      if (error_elem !== null) {
        let error_handle = await error_elem.getProperty( `textContent` );
        let system_error_text = await error_handle.jsonValue();

        result.error = system_error_text;

      // Error types we haven't accounted for
      } else {
        result.error = "Docassemble ran into an error on the page, but ALKiln does not know what the error is. Check the picture of this page. If a secret variable was used, there will be no picture.";
      }  // ends if error_elem !== null
    }  // ends if error_id_elem

    return result;
  },  // Ends scope.getLoadData()

  normalizeTable: async function ( scope, { var_data=null, raw_var_data=null }) {
    /* Return data derived from cucumber variable-setting data, from either an object format
     * (var_data) or an array format (raw_var_data). `var_data` only is used when calling
     * normalizeTable internally.
     */

    if (!var_data && !raw_var_data) {
      let no_data_msg = `ALKiln Internal error: normalizeTable called w/o var_data or raw_var_data:` +
          ` open an issue at https://github.com/SuffolkLITLab/ALKiln/issues/new if you see this!`;
      reports.addToReport( scope, { type: `error`, code: `ALK0119`, value: no_data_msg });
      throw Error(no_data_msg);
    }

    // Always use the raw var data if present; it has the full first row
    if (raw_var_data) {

      var_data = raw_var_data.hashes();
      // If this table doesn't have headers
      if (!(`var` in var_data[0]) || !(`value` in var_data[0])) {
        let raw_array = raw_var_data.raw();
        var_data = [];
        for (let row_raw of raw_array) {

          // Wrong number of columns error
          if (row_raw.length < 2 || row_raw.length > 3) {
            let more_or_less = `more`;
            if ( row_raw.length > 3 ) { more_or_less = `less`; }
            let bad_table_msg = `Your Story Table should have ${ more_or_less } than`
              + ` ${ row_raw.length } columns. Take another look at Story Table documentation at`
              + ` https://suffolklitlab.org/docassemble-AssemblyLine-documentation/docs/alkiln/writing#story-table.`
            reports.addToReport( scope, { type: `error`, code: `ALK0120`, value: bad_table_msg})
            throw Error(bad_table_msg);
          }

          if (row_raw.length == 2) {
            var_data.push({var: row_raw[0], value: row_raw[1]});
          } else {
            var_data.push({var: row_raw[0], value: row_raw[1], trigger: row_raw[2]});
          }
        }  // ends for every row in table
      }  // ends if this table doesn't have headers

    }  // ends if we have access to the full raw data

    // Support tables with no 'trigger' column
    let supported_table = [];

    for ( let row of var_data ) {
      // See tests > unit_tests > tables.fixtures.js > tables.old_to_current_formatting
      let actual_var_value = row.value;
      if (is_secret_var(row)) {
        actual_var_value = process.env[ row.flags.secret_name ];
        if ( actual_var_value === undefined ) {
          let not_in_env_msg = `ALKiln could not find the GitHub secret "${ row.flags.secret_name }".`
            + ` Check for a typo and check your workflow file.`
            + ` Read more about using GitHub secrets in your workflow file at`
            + ` https://suffolklitlab.org/docassemble-AssemblyLine-documentation/docs/alkiln/writing#secrets.`
          reports.addToReport( scope, { type: `error`, code: `ALK0121`, value: not_in_env_msg });
          throw ReferenceError(not_in_env_msg);
        }
      }  // ends if is secret var

      let result = {
        // NOTE: mutating frozen objects will fail silently, so don't mutate this attribute
        original: Object.freeze(row),
        artificial: false,
        // Give fake data if needed to prevent some kind of hidden input field from being found
        // See bug at https://github.com/plocket/docassemble-cucumber/issues/79
        // May be able to remove this once converted to `getAllFields`
        var: row.var || `alkiln_no_var_name`,
        value: actual_var_value,
        trigger: row.trigger || ``,
        // This will track how many times total the row or its connected
        // artificial rows are used. Artificial rows are only added for some rows.
        times_used: 0,
        used_for: {},
      }
      result.used_for[ result.var ] = 0;

      supported_table.push( result );
    }  // ends for every row

    log.debug({ code: `ALK0122`, context: `table`, },
      `scope.normalizedTable():`, supported_table
    );

    return supported_table;
  },  // Ends scope.normalizeTable()

  getAllFields:  async function ( scope, { html }) {
    /** Given HTML string of a page, returns a list of all the fields in it
    *  as some kind of sophisticated data? With their selectors, for example.
    *  We will choose selectors that will continue to identify the node, eve
    *  after a hidden field is revealed, etc.
    * 
    * TODO: Not sure where to bring in cheerio. Pass in `$` instead?
    * 
    * TODO: Consider getting more data here so that other functionality can use
    *   the data to reduce use of `page.evaluate()`.
    * */
    let fields = [];

    const $ = cheerio.load( html );  // Could this be on `scope`?

    // Get trigger var
    // This is the new trigger var element that developers will have to add to their interviews.
    // AssemblyLine will add it automatically unless someone overrides the values in their own interview.
    // See the report message to the dev below for a link to an example.
    let $trigger_elem = $( `#trigger` );
    if ( !$trigger_elem.length ) { $trigger_elem = $( `#sought_variable` ); }  // Backwards compatibility
    let encoded_trigger_var = $( $trigger_elem ).data( `variable` ) || ``;
    let trigger = fromBase64( encoded_trigger_var );

    let $proxies_node = $( `#alkiln_proxy_var_values` );
    let proxies = {};
    // If possible, get values of `x` and `i` that the dev put on the page
    if ( $proxies_node.length ) {
      // Empty strings are fine since that means that proxy is absent and won't come into play.
      proxies.x = fromBase64( $proxies_node.data( `generic_object` ) );
      for ( let index_var of `ijklmn`.split(``) ) {
        proxies[index_var] = fromBase64( $proxies_node.data( `index_var_${ index_var }` ) );
      }
    }

    // Some `show if` fields have `names` like '_field_n' instead of their var name. Ex: _field_1
    let field_like_names = await scope.getFieldNamesDict( scope, { $: $ });

    // All the different types of fields. Will deal with `option` once inside `select`

    // All these hidden inputs moved inside the da form element. We want to keep
    //   some hidden inputs, so we'll have to exclude the new neighbors.
    let not = `:not([name="${ [
      `_checkboxes`, `csrf_token`, `_event`, `_question_name`, `_tracker`, `_datatypes`, `_visible`, `_varnames`
    ].join('"]):not([name="') }"])`;
    let all_nodes = $(
      `#dasigpage canvas`
      + `, fieldset button, .da-fieldset button, .daquestionactionbutton, #daform button, #daform *[role="button"]`
      + `, fieldset input${ not }, .da-fieldset input${ not }, .da-form-group input${ not }, #daform input${ not }`
      + `, .da-form-group select, #daform select, #daform form select`
      + `, .da-form-group textarea, #daform textarea`
    );
    let all_buttons = [];

    // // TODO: When various versions of da resolve the `GET` errors, re-activate
    // // this code out here instead of just for canvas elements.
    // let question_data = await scope.get_question_data( scope );

    for ( let node of all_nodes ) {
      let $node = $( node );
      let field_data = {
        selector: '',
        tag: node.name,
        guesses: null,
        type: node.attribs.type || ``,
        trigger: trigger,
      };

      // Often used for the variable name
      let encoded_name = $node.attr( `name` );

      if ( field_data.tag === `canvas` ) {  // $(`#dasigpage`).length > 0 && $(`#dasigpage`)[0].name ) {

        let question_data = await scope.get_question_data( scope );

        // ⚠️ Cheerio is unable to detect that some `.dasigsave` buttons are
        //   hidden. Ignore buttons here. Take care of it with puppeteer later.

        // Try for guesses that are most likely to be associated with the canvas
        encoded_name ??= scope.canvas_name.try_for_best_encoded( scope, {
          existing_guesses: field_data.guesses, $, trigger
        });
        if ( !encoded_name && !field_data.guesses ) {
          field_data.guesses = scope.canvas_name.try_for_mid_guesses( scope, {
            question_data
          });
        }

        // Resort to names that may have proxy vars, such as x and i. See
        //  docassemble generic objects and index vars. They are more
        //  ambiguous since they could match multiple variables.

        if ( !encoded_name && !field_data.guesses ) {
          field_data.guesses = scope.canvas_name.try_for_worse_guesses( scope, {
            question_data
          });
        }
        if ( !encoded_name && !field_data.guesses ) {
          encoded_name = scope.canvas_name.try_for_worse_encoded( scope, {
            question_data
          });
        }
        // ✏️ var_names handles an undefined encoded_name just fine

        // If we have none of those, we need to tell the user we have too little
        //   information to set the signature field variable We'll fail later
        //   when we can take a proper screenshot.
        if ( !field_data.guesses && !encoded_name ) {
          reports.addToReport(scope, {
            type: `error`,
            code: `ALK0123`,
            value: `You cannot sign a signature page with this ALKiln Step `
              + `because the interview's HTML is missing data. Use the "I sign" `
              + `Step instead. You can also read documentation about `
              + `how to add the "trigger" to the interview HTML.`
          });
          // Discuss: Throw here?
        }
      }  // end if signature page
      
      // The selector we'll use to set the DOM node's value later
      if ( !field_data.selector ) {
        field_data.selector = await scope.getFieldSelector( scope, { $, node });
      }

      // Action buttons keep their var name in a unique place
      // TODO: add examples of the hrefs
      if ( $( node ).hasClass( 'daquestionactionbutton' )) {
        let href = node.attribs.href;
        let match = href.match( /action=([^&]*)/ );
        if ( match ) {
          encoded_name = match[1];
        } else {
          // Some action buttons just use urls instead of da actions
          // This means the first guess of the name should be the encoded_name
          // TODO: This only replaces the chars at the start of the string. Is that
          // intentional? Does this `.replace()` need the `g` flag?
          encoded_name = href.replace(/^[A-Za-z0-9]*/, '_');
        }
      }

      if ( !encoded_name ) {
        // Some fields, like comboboxes, have a weird var name setup
        encoded_name = $node.attr( `id` );
      }

      // ====================
      // Table rows
      // ====================
      // "None of the above" checkbox/object radio options don't contain their variable's name
      let is_none_of_the_above = false;
      if ( $node.hasClass('danota-checkbox') || $node.parents(`.da-field-container-datatype-object_radio`).name ) {
        is_none_of_the_above = true;
        let first_sib = $(node.parent).find( 'input' )[0];
        encoded_name = first_sib.attribs.name;
        // TODO: Do we need daaota as well? ("all of the above")
      }

      let var_names = await scope.getPossibleDecodedNames( scope, {
        not_decoded: encoded_name,
        field_like_names,
        is_none_of_the_above: is_none_of_the_above,
        proxies,
      });

      // button, radio, checkbox yesno, and maybe others need the value of the `value` attribute
      let values = [];
      if ( node.name === `select` ) {
        // Get possible values
        values = await scope.getOptionValues( scope, { $select: $node });
      }
      if ( values.length === 0 && node.attribs.value ) {
        // TODO: Add links to docs about da YAML values that devs never fill in themselves and
        // so don't know what they are. E.g. yesnomabye -> True/False/None.
        // TODO: Text inputs and textareas must ignore the value, etc. How?

        // Get the current value for not `select` fields
        values.push( node.attribs.value );
      }

      // TODO: Try replacing null coalescing with using the guesses as var
      //   names.
      field_data.guesses ??= await scope.add_values_if_needed( scope, { var_names, values });
      if ( scope.is_button_ish( scope, { field: field_data }) ) {
        // Discuss: This makes sure buttons are matched with table rows last. Is
        //   that useful? Appropriate?
        all_buttons.push( field_data );
      } else {
        fields.push( field_data );
      }

    }  // ends for every node

    let on_page = [ ...fields, ...all_buttons ];

    log.debug({ code: `ALK0124`, context: `page fields`, },
      JSON.stringify( on_page, null, 2 )
    );
    return on_page;
  },  // Ends scope.getAllFields()

  get_question_data: async function ( scope ) {
    /**
     * Return server data about the current question.
     * 
     * da v1.10.n or greater removes some info from the DOM, such as on the
     *   signature page, so we need to supplement our info when possible. We can
     *   do this by making a GET request for the current page data in the
     *   browser. See https://docassemble.org/docs/api.html#session_question. If
     *   we had an API key for the user or an admin, we could use the API, but
     *   we cannot guarantee having that API key without making a lot more work
     *   for authors.
     * 
     * Discuss: Do we need to wait longer for a server response, as we do for a
     *   page response?
     * 
     * @param {Object} scope - Tests state object
     * 
     * @returns {Object} - the question & field data from the current page
     * */
    let question_data = { ok: false, status: -1 };
    let question_response = null;

    try {
      question_response = await scope?.page?.evaluate?.( async () => {
        /**
         * Return da "question data" from the server for the current page
         * 
         * ‼️ On system error caused by `GET` request, AL's da v1.9.n first
         *   detects the error, but it stays invisible to the DOM since the
         *   page hasn't been reloaded. Then, when the test presses to
         *   continue, a new error appears. Unfortunately, the old error is
         *   lost, so we won't be able to retrieve it through the DOM. We may
         *   want to switch to catching errors during the field-getting part
         *   of the life-cycle if we want to be able to handle this robustly.
         *   I'm not sure what other issues will arise at that point.
         * 
         * @returns {object} -
         *   { ok: false };  // ok -> response status or false
         *   | { ok, status, ...data, ...( await response.json() ) }
         *   | { ok, status, alk_msg: err_msg, ...data, html: await response.text() }
         *   | { ok, status, alk_msg: err_msg }
         *   | { ok: false, alk_msg: err_msg, error: response_err.message }
         * */
        let q_resp_err_msg = `Docassemble couldn't process this page's JSON. ALKiln's`
        + ` will do its best, but may fail. We would love a report for this.`;
        let data = { ok: false, alk_msg: null };
        try {
          let response = await fetch(
            window.location.href.replace(`interview?`, `interview?json=1&`)
          );

          data.ok = response.ok;
          data.status = response.status;

          let content_type = response?.headers?.get?.(`content-type`);
          if ( content_type?.startsWith?.(`application/json`) ) {
            return { ...data, ...( await response.json() ) };

          } else if ( content_type?.startsWith?.(`text/plain`) ) {
            return { ...data, alk_msg: q_resp_err_msg, html: await response.text() };

          } else {
            // Research: How can we get in here? What other content-types that
            //   we could get give response ok?
            return { ...data, alk_msg: q_resp_err_msg, content_type };
          }  // ends content-type check

        } catch ( response_err ) {
          // Error might be caused by non-da page author navigated to when, for
          //   example, testing an "Exit" destination.
          return { ok: false, alk_msg: q_resp_err_msg, error: response_err.message, }
        }  // ends fetch try
        
        return data;
      } );  // ends page.evaluate() call
    } catch ( question_data_error ) {
      question_response = { ok: false, alk_msg: q_resp_err_msg, error: question_data_error.message, }
    }

    question_data = question_response || question_data;
    // If we didn't get JSON response, we're assuming fetch ran into a problem.
    //   This isn't critical info. Other ALKiln code will throw if warranted.
    if ( !question_data.ok ) {
      scope.log_question_data_not_ok( scope, { data: question_data });
      return { ok: false };
    }

    return question_data;
  },  // Ends get_question_data

  log_question_data_not_ok: function ( scope, { data={} }) {
    /**
     * Log question_data response props appropriately.
     * 
     * @param {Object} scope - Tests state object
     * @param {Object} obj - Named args
     * @param {Object} obj.data - Data for a non-JSON response to fetching
     *     docassemble current question data
     * 
     * Possible data shapes:
     *   { ok: false };  // ok -> response.ok or false
     *   | { ok, status, ...data, ...( await response.json() ) }
     *   | { ok, status, alk_msg: err_msg, ...data, html: await response.text() }
     *   | { ok, status, alk_msg: err_msg, content_type }
     *   | { ok: false, alk_msg: err_msg, error: response_err.message }
     * 
     * @returns {string} - Log text
     * */
    let default_msg = `ALKlin skipped processing the current page's server data.`;
    let qst_msgs = [ data.alk_msg || default_msg, ]

    if ( data.status || data.html || data.error || data.content_type ) { qst_msgs.push(``); }

    if ( data.status ) { qst_msgs.push(`Response status: ${ data.status }`); }
    if ( data.content_type ) { qst_msgs.push(`Content type: ${ data.content_type }`) }
    if ( data.html ) {
      let $ = cheerio.load( data.html );
      qst_msgs.push( $('#damain')?.text?.() || data.html );
    }
    if ( data.error ) { qst_msgs.push( data.error ); }

    return log.debug({ level: `warn`, code: `ALK0282`, context: `question_data`,
      }, qst_msgs.join(`\n`));
  },

  canvas_name: {
    try_for_best_encoded: function( scope, { existing_guesses, $, trigger }) {
      /**
       * Returns the canvas' encoded var instance name if possible. Otherwise
       *   returns null.
       * 
       * @param {Object} scope - Tests state object
       * @param {Object} obj - Named arguments
       * @param {Object} obj.existing_guesses - List of existing guesses
       * @param {Object} obj.$ - cheerio
       * @param {Object} obj.trigger - Name of the var the interview is seeking
       * 
       * @returns {string} - Encoded variable instance name
       * 
       * @example
       * scope.canvas_name.try_for_best_encoded( scope, { existing_guesses, $, trigger }
       * // cHJveHlfbGlzdFswXS5zaWduYXR1cmU // decoded: people[0]...
       * */
      if ( existing_guesses?.length > 0 ) { return null; }
      return (
        // v1.9.n: If da server's config value of `restrict input
        //   variables` set to True, `_save_as` should work to get the var
        //   name. v 1.10.n, unknown
        $(`input[name="_save_as"]`)?.attr?.(`value`)
        || trigger  // From ALKiln custom HTML author may or may not be using
        || null
      );
    },

    try_for_mid_guesses: function( scope, { question_data }) {
      /**
       * If possible, returns a list of one string - a decoded instance name
       *   that likely belongs to the canvas var. Otherwise returns null.
       *   Example: people[0].signature.
       * 
       * @param {Object} scope - Tests state object
       * @param {Object} obj - Named arguments
       * @param {Object} obj.question_data - Docassemble server data about the
       *     current question
       * 
       * @returns {array} - List of one decoded canvas element name
       * 
       * @example
       * scope.canvas_name.try_for_mid_guesses( scope, { field_data, question_data })
       * // people[0].signature  // If it's the first one in the list, that is
       * */
      // `event_list` contains decoded instance names of variables. Sadly, this
      //   code assumes the first item of `event_list` is the canvas name. Note,
      //   though, that I've been unable to trigger an event_list with multiple
      //   items.
      if ( question_data?.event_list?.[0] ) {
        return [ question_data.event_list[0] ];
      }
      return null;
    },

    try_for_worse_guesses: function( scope, { question_data }) {
      /**
       * If possible, returns a list of one string - a decoded var name that
       *   likely belongs to the canvas, but may contain x, i, or other such
       *   proxy variable names instead of the intrinsic name. Otherwise returns
       *   null. Example: x[i].signature. Note that I've been unable to trigger
       *   a `fields` list with multiple items.
       * 
       * @param {Object} scope - Tests state object
       * @param {Object} obj - Named arguments
       * @param {Object} obj.question_data - Docassemble server data about the
       *     current question
       * 
       * @returns {[string]} - List of one decoded canvas, maybe proxy, var name
       * 
       * @example
       * scope.canvas_name.try_for_mid_guesses( scope, { question_data })
       * // x[i].signature
       * */
      // The canvas should be the only field on the page, so the assumption that
      //   the canvas's name is the first item of `fields` should be reasonable.
      if ( question_data?.fields?.[0]?.variable_name ) {
        return [ question_data.fields[0].variable_name ];
      }
      return null;
    },

    try_for_worse_encoded: function( scope, { question_data }) {
      /**
       * If possible, returns an encoded var name that likely belongs to the
       *   canvas, but may contain x, i, or other such proxy variable names
       *   instead of the intrinsic name. Otherwise returns null. Example:
       *   x[i].signature. Note that I've been unable to trigger a `fields` list
       *   with multiple items.
       * 
       * @param {Object} scope - Tests state object
       * @param {Object} obj - Named arguments
       * @param {Object} obj.question_data - Docassemble server data about the
       *     current question
       * 
       * @returns {string} - Encoded canvas, maybe proxy, var name
       * 
       * @example
       * scope.canvas_name.try_for_mid_guesses( scope, { question_data })
       * // eFtpXS5zaWduYXR1cmU  // Decodes to x[i].signature
       * */
      // The canvas should be the only field on the page, so assuming the
      //   canvas's name the first item of `fields` should be reasonable.
      // Last resort, encoded name. Example: eFtpXS5zaWduYXR1cmU which decodes to (x[i]...).
      return question_data?.fields?.[0]?.variable_name_encoded;
    },
  },

  getPageJSON: async function ( scope ) {
    /* Get the JSON data of the current page. */
    return await scope.page.evaluate(async function ( elem ) {
      return await get_interview_variables();
    });
  },  // Ends scope.getPageJSON()

  getFieldSelector: async function ( scope, { $, node }) {
    /* Given the page object and the node object, return the selector
    * we'll use to set the field's value later. Excludes `canvas`.
    * 
    * What shall we select? Checkbox and radio input elements are
    * hidden and puppeteer does not interact with hidden elements, so
    * it would need their labels. Should we still get the `input`
    * nodes and use `.click()` them ourselves? Is there a downside?
    * 
    */
    // This even gets something unique enough for 'none of the above' checkboxes
    let selector = `${ node.name }`;   // element tag
    if ( node.attribs.name ) { selector += `[name="${ node.attribs.name }"]`; }
    if ( node.attribs.value ) { selector += `[value="${ node.attribs.value }"]`; }
    if ( node.attribs.id ) { selector += `[id="${ node.attribs.id }"]`; }
    if ( node.attribs.class ) { selector += `[class="${ node.attribs.class }"]`; }
    if ( node.attribs.role ) { selector += `[role="${ node.attribs.role }"]`; }
    if ( $( node ).attr( 'data-linknum' )) { selector += `[data-linknum="${ $( node ).attr( 'data-linknum' ) }"]`; }
    // Everything should be in #daquestion and that's also how our unit tests and fixtures work.
    selector = '#daquestion ' + selector;

    // Make sure this selector matches only one node
    let matching_nodes = $( selector );
    // This check is here to ensure safety of future development. If there is more
    // or less than one match, this code may have unexpected behavior later.
    // Really need everything to be unique here if at all possible. Shall we resort
    // to parents and n-th child?
    // Exceptions: Some specific fields can be duplicates without being dangerous
    if (
      matching_nodes.length > 1
      && !selector.includes(`[class="file-caption-name"]`)
      && !selector.includes(`fileinput-cancel`)  // File upload
      && !selector.includes(`fileinput-remove`)  // File upload
      && !selector.includes(`kv-file`)  // File upload
    ) {
      let msg = `${ matching_nodes.length } items on this page matched the base64 encoded name '${ selector }'. You may be setting the same variable in multiple places on this page.`;
      reports.addToReport(scope, { type: `warning`, code: `ALK0125`, value: msg });
    }

    return selector;
  },  // Ends scope.getSelector()

  add_values_if_needed: async function ( scope, { var_names, values }) {
    /* Return variable names and values combined in ways that can
    * try to match table rows. Tables can have two properties:
    * variable name and value. Despite it's name, non-mutating. */
    log.debug({ code: `ALK0126`, context: `matching`, },
      `scope.add_values_if_needed() var_names:`, var_names, `values:`, values
    );
    let possible_table_rows = [];
    for ( let var_name of var_names ) {
      // Inputs like textareas don't have values
      if ( values.length > 0 ) {
        for ( let value of values ){
          possible_table_rows.push({ var: var_name, value: value, });
          // Ignore blanks, and values that certainly aren't base64 encoded like True and False
          // Modified from https://stackoverflow.com/a/8571649/11416267
          // DA doesn't use `==` to pad base 64
          // TODO: How are 'None', 'True', and 'False' being handled?
          if (value !== undefined && value !== null
              && value !== 'None' && value !== 'True' && value !== 'False'
              && value.match(da_base64_regex)) {
            let value_decoded = fromBase64(value);
            let values_decoded = scope.decodeFully( scope, { expr_str: value_decoded });
            for (let possible_val of values_decoded) {
              possible_table_rows.push({var: var_name, value: possible_val, });
            }
          }
        }
      } else {
        possible_table_rows.push({ var: var_name, value: '', });
      }
      
    }  // end iterate through row possibilities

    return possible_table_rows;
  },  // Ends scope.add_values_if_needed()

  getFieldNamesDict: async function ( scope, { $ }) {
    /* Returns an object containing a map of the `_field_n` names and
    * their matching variable names. If none exist, returns an empty object.
    * 
    * `show if` fields have `_field_n` in the DOM instead of their var name,
    * e.g. `_field_2`. Fortunately, there's a da DOM node that contains
    * a map between such a string and the actual var name.
    * See https://github.com/plocket/docassemble-cucumber/issues/173
    * Example: { _field_0: 'some_checkbox_field' }
    */
    if ( !$('input[name="_varnames"]')[0] ) { return {}; }

    // TODO: Why are we docoding the field names here? We could decode them later, right?
    // In `getPossibleDecodedNames` we could do:
    // if ( field_like_original_names[ not_decoded ] ) {
    //   still_encoded = field_like_names[ not_decoded ];
    //   decode( still_encoded )
    // }

    let field_like_names = {};
    let field_like_names_encoded = $('input[name="_varnames"]')[0].attribs.value;
    let field_like_names_str = fromBase64( field_like_names_encoded );
    let field_like_names_json = JSON.parse( field_like_names_str );
    for ( let field_like_key in field_like_names_json ) {
      let field_like_DOM_name = fromBase64( field_like_key );
      // Even with `multiselect`, field names are only encoded once
      let field_like_var_name = fromBase64( field_like_names_json[ field_like_key ] );
      field_like_names[ field_like_DOM_name ] = field_like_var_name;
    }

    return field_like_names;
  },  // Ends scope.getFieldNamesDict()

  getPossibleDecodedNames: async function ( scope, {
    not_decoded,
    field_like_names={},
    is_none_of_the_above=false,
    proxies={}
  }) {
    /** Given a potentially base64 encoded string and a map of `_field_n` to var names, return
    * the decoded possible var names and, sometimes, values that the
    * encoded string could be. Only some node names actually use `_field_n`.
    * 
    * They might not be the actual var and value names. They might
    * be proxy names (e.g. thing[i]).
    * We now don't try to guess proxy var names, though. We have the developer put
    * them directly in the data table with the value they want to set and
    * include the trigger variable. Even though the proxy var name is the same
    * in different iterations of the page, the unique trigger variable lets us
    * know which value to set.
    * See https://github.com/plocket/docassemble-cucumber/issues/256
    * 
    * TODO: Check if base64-encoded strings could be indicated somehow in their
    * encoded string. Like ending in _base64 or _64
    * TODO: We'll probably eventually have to search for `[B'encoded']` and such
    * iteratively to get all of them. Hasn't cropped up yet, though.
    *  
    *  @param not_decoded {str} - potentially base64 encoded string from the node
    *  @param field_like_names {obj} - e.g. `{ _field_0: 'some_checkbox_var_name' }`
    *  @param is_none_of_the_above {bool} - is the field a 'none of the above' field?
    *  @param proxies {obj} - e.g. `{ x: str, i: str, j: str, ... n: str }`. Empty strings
    *     are fine since that means that proxy is absent and won't come into play.
    */

    // E.g. continue buttons that don't set a variable
    if ( not_decoded === undefined ) { return []; }
    // Not sure it's necessary to have both with and without proxies here
    let guesses = scope.with_and_without_proxies( scope, {
      var_name: `${ not_decoded }`,
      proxies,
    });

    // Names can be encoded multiple times, so start peeling the layers
    let decoded_once = fromBase64( not_decoded );
    // If this is of the format `_field_n`, we need to get the actual matching var name
    if ( field_like_names[ decoded_once ] ) {
      decoded_once = field_like_names[ decoded_once ];
    }

    try {
      // We think this never has proxy vars
      let action_button_json = JSON.parse( decoded_once );
      if ( action_button_json.action ) { decoded_once = action_button_json.action }
    } catch ( error ) {
      // Things that are not action buttons can't be parsed this way.
      // A special error for action buttons requires passing the node in here too, which is a lot to pass in.
      // TODO: Should we move this back into `getAllFields()`?
    }

    // Include `not_decoded` since the name might not be encoded
    // TODO: Should we try to replace proxies in `not_decoded`. I can't
    // think of an occasion where that would be necessary.
    guesses = guesses.concat( scope.decodeFully( scope, {
        expr_str: decoded_once,
        field_like_names,
        is_none_of_the_above,
        proxies
      })
    );

    return guesses;
  },  // Ends scope.getPossibleDecodedNames()

  decodeFully: function ( scope, {
    expr_str,
    field_like_names = {},
    is_none_of_the_above=false,
    proxies={}
  }) {
    /**
    * Given a DA variable or value name, make sure it's fully decoded from base64.
    *  @param expr_str {str} - a python variable string, potentially partially base64 encoded
    *    Some examples:
    *    - my_variable
    *    - checkboxes_choices[B'Y2hlY2tib3hfb3RoZXJfb3B0XzI']
    *    - foo[bar][B'Y2hlY2tib3hfb3RoZXJfb3B0XzI']
    *  @param field_like_names {obj} - e.g. `{ _field_0: 'some_checkbox_var_name' }`
    *  @param is_none_of_the_above {bool} - is the field a 'none of the above' field?
    *  @param proxies {obj} - e.g. `{ x: str, i: str, j: str, ... n: str }`. Empty strings
    *     are fine since that means that proxy is absent and won't come into play.
    */
    // Some fields have a key hidden inside them.
    // This gets the variable name before the final brackets, and the likely
    // still base64 encoded string inside the brackets
    let before_and_in_brackets = expr_str.match( /^(.*)\[[BRO]'(.*)'\]/ );

    // Of the format `foo[B'encoded']` or `foo[R'encoded']`
    // The B means internal to docassemble, the encoded portion is a string,
    // and the R means that the python `repr` function was called with a
    // non-string object
    // See https://github.com/jhpyle/docassemble/blob/595ad0a08572c0188f9ab49b1a6af99a3621cd42/docassemble_base/docassemble/base/standardformatter.py#L2108

    // =====================
    // Ex: checkboxes_choices[B'Y2hlY2tib3hfb3RoZXJfb3B0XzI']
    // Ex: checkboxes_choices[R'Y2hlY2tib3hfb3RoZXJfb3B0XzI']
    let possible = [];
    if ( before_and_in_brackets ) {
      let key_or_name = before_and_in_brackets[1];
      // If this is of the format `_field_n`, we need to get the actual matching var name.
      let var_name = field_like_names[ key_or_name ] || key_or_name;

      let dictionary_key = before_and_in_brackets[2];

      // Our own marker for a 'none of the above' checkbox choice
      if ( is_none_of_the_above ) {
        // possible.push( `${ var_name }['None']` );
        possible = possible.concat( scope.with_and_without_proxies( scope, {
          var_name: `${ var_name }['None']`,
          proxies,
        }));
      } else {

        // TODO: Just use try/catches?

        if (dictionary_key.match(da_base64_regex)) {
          // Get the choice name. E.g. option_1, option_2
          let dictionary_key_decoded = fromBase64( dictionary_key );
          // possible.push( `${ var_name }['${ dictionary_key_decoded }']` );
          possible = possible.concat( scope.with_and_without_proxies( scope, {
            var_name: `${ var_name }['${ dictionary_key_decoded }']`,
            proxies,
          }));
          if (dictionary_key_decoded.match(da_base64_regex)) {
            try {
              // The part inside `[B|R|O'encoded']` could need one more decoding.
              // possible.push(`${ var_name }['${ fromBase64( dictionary_key_decoded ) }']`);
              possible = possible.concat( scope.with_and_without_proxies( scope, {
                var_name: `${ var_name }['${ fromBase64( dictionary_key_decoded ) }']`,
                proxies,
              }));
            } catch ( err ) {}  // It wasn't double encoded. Do nothing.
          }
        }
      }

    // =====================
    // If bracket regex didn't match, just use var name
    } else {
      possible = possible.concat( scope.with_and_without_proxies( scope, {
        var_name: `${ expr_str }`,
        proxies,
      }) );
    }
    return possible;
  },

  with_and_without_proxies: function ( scope, { var_name, proxies={} }) {
    /** Given a variable or value's possible name and a map of values for
     *    each proxy variable, return a list of either one or two strings.
     *    It always includes the given variable name. If proxies were found
     *    and replaced, the list also includes a version of the variable
     *    name in which the proxies have been replaced by their values.
     *
     * Proxies are generic objects (x) or index variables (i, j, k, l, m, n).
     *
     * @param { string } var_name - The possible name of a variable or value
     * @param { Object } proxies - A map of proxy variables to their values on
     *    the HTML page, if they're there.
     *
     * @returns {Array<string>} - An array of at least one string - var_name
     *    itself. Possibly a second value where proxy variables in var_name
     *    are replaced with their values (if the proxy variables are present
     *    and if their values are passed in).
     * */
    // We could combine these regexes, but this may be easier to read
    let generic_obj_regex = /^(x)\b/;
    let index_var_regex = /(?<=\[)([ijklmn])(?=\])/g;
    // If proxies exist in the HTML, replace any proxies in the variables
    // with those values.
    let new_name = var_name;
    if ( proxies.x !== '' && proxies.x !== undefined ) {
      new_name = new_name.replace( generic_obj_regex, proxies.x );
    }
    new_name = new_name.replace( index_var_regex, function(match) {
      if ( proxies[ match ] === '' || proxies[ match ] === undefined ) {
        return match;
      } else {
        return proxies[ match ];
      }
    });

    // The older versions of Story Table need to see "x", "i", etc.,
    // so keep that old name around.
    let unique_names = [ var_name ];
    // If there were proxies, add the new version of the name
    if ( new_name !== var_name ) { unique_names.push( new_name ); }

    return unique_names;
  },  // Ends scope.with_and_without_proxies()

  getOptionValues: async function ( scope, { $select }) {
    /* Returns all the option node values of the select node. */
    let options = [];
    let option_nodes = $select.find( `option` );
    for ( let opt of option_nodes ) {
      // Some options don't have a value, like for ajax comboboxes
      if ( opt.attribs.value !== undefined ) {
        options.push( opt.attribs.value );
      }
      // Dropdowns created w/ objects are base64 encoded; but it's handled in add_values_if_needed
    }
    return options;
  },  // Ends scope.getOptionValues()


  // TODO: Maybe add `from_story_table` to the var data table (array...)
  getMatchingRows: async function ( scope, { field, var_data }) {
    /** Given var_data, a list of objects with variable data for
    * setting fields, and an object for a DOM field, returns list of the
    * rows that match the DOM field. That list of story table rows may be empty.
    *
    * Using a `trigger` column is deprecated, but still used in many tests in the wild.
    * For notes on trigger var, see https://suffolklitlab.org/docassemble-AssemblyLine-documentation/docs/alkiln/#trigger
    * 
    * @param var_data {arr} - fields and the values they can be set to
    * @param var_data[n].var {str} - name of variable to set
    * @param var_data[n].value {str} - choice to set or value to set
    * @param var_data[n].trigger {str} - the variable that triggered the
    *    page to be shown
    * 
    * @param field - data representing one DOM field
    * @param field[n].selector {str} - used to find the DOM node
    * @param field[n].tag {str} - HTML tag of node
    * @param field[n].type {str} - HTML type of node if it has one
    * @param field[n].guesses {arr} - arr of objects that could
    *    possibly match a table row's `var` column
    * @param field[n].guesses[n].var {str} - name of variable
    * @param field[n].guesses[n].value {str} - value of a choice
    * @param <field[n].guesses[n].trigger> {str} - var name that triggered this page
    * 
    * @returns [ var_data[n] ]
    * @returns [{
    *   table_row: var_data[n],
    *   field: {
    *     selector: str,
    *     guesses: [{ values: [str] }]
    *   }
    * }]
    * What does it return when there's no match?
    */

    let rows_that_match_field_names = [];
    let uses_proxies = false;  // See "proxies" notes further down
    let trigger_might_be_needed = true;

    // There are multiple guesses because field names are sometimes encoded
    for ( let guess of field.guesses ) {
      for ( let table_row of var_data ) {
        let this_row_matches_this_field = false;

        // If the dev uses single instead of double quotes, etc, allow that
        let names_match = await scope.matchNeutralizedQuotes( scope, { value1: guess.var, value2: table_row.var });
        let values_match = await scope.matchNeutralizedQuotes( scope, { value1: guess.value, value2: table_row.value });

        // Check different things for different fields. An input box won't
        // be expected to have the same value as the var you want to set while
        // a radio button and its table row need to have a matching value.
        switch ( field.tag ) {
          case 'button':
          case 'select':
            if ( names_match && values_match ) { this_row_matches_this_field = true; }
            break;

          case 'canvas':
          case 'textarea':
          case 'a':
            if ( names_match ) { this_row_matches_this_field = true; }
            break;

          case 'input':
            if ( field.type === 'radio' ) {
              if ( names_match && values_match ) { this_row_matches_this_field = true; }
            } else {  // Some kind of text input
              if ( names_match ) { this_row_matches_this_field = true; }
            }
            break;
        }

        if ( this_row_matches_this_field ) {
          rows_that_match_field_names.push( table_row );
          // Check this until the value is set to `true` (if it ever is)
          // If the field uses proxy variables - x, i, j, etc, flag it. See "proxies" note.
          uses_proxies = uses_proxies || guess.var.match( proxies_regex );

          // TODO: can we just use `uses_proxies` in here?
          if ( table_row.trigger === scope.trigger_not_needed_flag ) {
            trigger_might_be_needed = false;
          }
        } // end if this_row_matches_this_field

      }  // ends for each table row
    }  // ends for each field row possibility

    // Proxies:
    // When a dev has a loop with an index var or generic object, the
    // same variable name will be used over and over, e.g.`users[i].name.first`.
    // In a regular Step, there's no ambiguity about the value to set.
    // In a dev's story table, though, there could be multiple rows that match
    // a field named `users[i]`. For kiln to know which row to use on which
    // page, we need the one unique HTML string that will appear on the page -
    // the trigger var name. When a row with `users[i]` has a "trigger" column
    // value that matches the page HTML's trigger var name, kiln will know to
    // use the value from that row. We need to find the matching row.
    let final_matching_rows = [];
    if ( trigger_might_be_needed && uses_proxies && rows_that_match_field_names.length > 0 ) {

      let rows_that_also_match_trigger_name = [];
      let rows_without_a_trigger_name = [];
      let rows_with_conflicting_trigger_names = [];

      let page_trigger_name = field.trigger;

      // field/page trigger name is needed but is missing.
      if ( !page_trigger_name ) {
        let page_trigger_warning = `You are using a 3-column Story Table. If possible, you should `
          + `think about switching to the newer, easier, 2-column Story Table. That will probably `
          + `get rid of this warning. Read more at `
          + `https://suffolklitlab.org/docassemble-AssemblyLine-documentation/docs/alkiln/trouble#deprecated-story-tables. `
          + `If you still want to use this 3-column format, here is more info about the warning: `
          + `A field on this page uses an index variable or a generic object in a 3-column `
          + `Story Table, but the page is missing the ALKiln "trigger" variable's name. See `
          + `https://suffolklitlab.org/docassemble-AssemblyLine-documentation/docs/alkiln/#a-missing-trigger-variable.`;
        reports.addToReport(scope, { type: `warning`, code: `ALK0127`, value: page_trigger_warning });
      }

      for ( let row_that_matches_this_field of rows_that_match_field_names ) {

        let table_row_trigger_name = row_that_matches_this_field.trigger;

        if ( !table_row_trigger_name ) {
          // var/row trigger name is (probably) needed but is missing. Caveat: If there's
          // only one page in the proxy var loop and there's only one row (like the "I set the var"
          // Step), trigger name is not needed, but I'm not sure how we figure out all those
          // things here and log a useful message.

          // First, make the row data more readable to humans.
          let row_as_story_table = reports.convertToOriginalStoryTableRow( scope, { row_data: row_that_matches_this_field });
          let row_trigger_warning = `This 3-column Story Table row needs a value in the "trigger" `
            + `column, but it is empty. The test might get unexpected results. See `
            + `https://suffolklitlab.org/docassemble-AssemblyLine-documentation/docs/alkiln/#trigger.`
            + `\nThe rows:\n${ row_as_story_table }`;
          reports.addToReport(scope, { type: `warning`, code: `ALK0128`, value: row_trigger_warning });

          rows_without_a_trigger_name.push( row_that_matches_this_field );
        } else {
          let triggers_match = await scope.matchNeutralizedQuotes( scope, { value1: page_trigger_name, value2: table_row_trigger_name });
          if ( triggers_match ) {
            rows_that_also_match_trigger_name.push( row_that_matches_this_field );
          } else {
            rows_with_conflicting_trigger_names.push( row_that_matches_this_field );
          }
        }
      }  // ends for each row_that_matches_this_field

      // Be very permissive, based on feedback. See https://github.com/SuffolkLITLab/ALKiln/issues/464#issuecomment-1005166616
      if ( rows_that_also_match_trigger_name.length > 0 ) {
        final_matching_rows = rows_that_also_match_trigger_name;
      } else {
        final_matching_rows = rows_without_a_trigger_name;
      }

      // Warn the user if all matching rows had trigger names that conflicted.
      // Missing trigger names don't count as conflicting. [Did this mean missing in the table or in the page?]
      if ( final_matching_rows.length === 0 ) {

        // First, make the row data more readable to humans.
        let conflicts_as_story_table_rows = [];
        for ( let row of rows_with_conflicting_trigger_names ) {
          let table_str = reports.convertToOriginalStoryTableRow( scope, { row_data: row });
          conflicts_as_story_table_rows.push( table_str );
        }

        let all_trigger_names_conflict_msg = `${ rows_that_match_field_names.length } `
          + `Story Table row(s) matched a field name, but didn't match a trigger `
          + `variable. This 3-column Story Table might be missing a row or a trigger variable. `
          + `The test will have to ignore this field. See `
          + `https://suffolklitlab.org/docassemble-AssemblyLine-documentation/docs/alkiln/#trigger.`
          + `\nThe row(s) data:\n${ conflicts_as_story_table_rows.join( `\n` )}`
          + `\nThis field's data:\n${ JSON.stringify( field )}`;
        reports.addToReport(scope, {
          type: `warning`,
          code: `ALK0129`,
          value: all_trigger_names_conflict_msg
        });
      }

    } else {
      // These should be used if NO trigger name was needed
      final_matching_rows = rows_that_match_field_names;
    }  // ends if need trigger name to match

    // Dev may have accidentally included a row more than once.
    if ( final_matching_rows.length > 1 ) {

      // First, make the row data more readable to humans.
      let rows_as_story_table = [];
      for ( let row of final_matching_rows ) {
        let table_str = reports.convertToOriginalStoryTableRow( scope, { row_data: row });
        rows_as_story_table.push( table_str );
      }

      let multiple_matches_msg = `Do you have a duplicate story table row? `
        + `Multiple story table rows match this field's variable name. `
        + `The test will use the last row that matched.`

      if ( trigger_might_be_needed ) {
        multiple_matches_msg += ` See https://suffolklitlab.org/docassemble-AssemblyLine-documentation/docs/alkiln/#trigger.`
      }
      multiple_matches_msg += `\nThe matching rows:\n${ rows_as_story_table.join(`\n`) }`
        + `\nThis field's data:\n${ JSON.stringify( field )}`;
      reports.addToReport(scope, { type: `warning`, code: `ALK0130`, value: multiple_matches_msg });
    }

    log.debug({ code: `ALK0131`, context: `matching`, },
      `final_matching_rows:`, final_matching_rows
    );
    if ( final_matching_rows.length == 0) {
      log.debug({ code: `ALK0132`, context: `matching`, },
        `0 matching rows for this field on the page:`, field
      );
    }

    return final_matching_rows;
  },  // Ends scope.getMatchingRows()


  matchNeutralizedQuotes: async function ( scope, { value1, value2 }) {
    /* Returns true if value1 matches value2 when they're turned into
    * strings and single vs. double quote mismatches are neutralized. */
    let val_1_str = `` + value1;
    let val_2_str = `` + value2;
    let val_1_escaped = escape_regex( val_1_str );
    let val_1_regex = new RegExp(`^${ val_1_escaped.replace(/['"]/g, `['"]`)}$`);
    return val_2_str.match( val_1_regex );
  },  // Ends scope.matchNeutralizedQuotes()

  setVariable: async function ( scope, { field, var_data }) {
    /* Returns true if the field was set.
    *
    * TODO: Will the selector ever change the second time around?
    *   If so, we need to store the handles before this.
    * 
    * @returns bool
   */
    let row_used = null;

    let matching_input_rows = await scope.getMatchingRows( scope, { var_data, field });

    // Nothing to set if there are no matching table rows
    if ( matching_input_rows.length <= 0 ) { return row_used; }
    // Want this info for the report later
    field.matching_input_rows = matching_input_rows;

    // Take a while to load sometimes
    if ( field.tag === 'canvas' ) {
      await scope.page.waitForSelector('#dasigcanvas');
    }

    let handle = await scope.get_handle_from_field( scope, { field: field });
    // TODO: expect elem to exist

    // After each previous input, figure out if this input is (now/still) disabled
    // TODO: Consider testing for disabled this before we get the matching row
    let disabled = await handle.evaluate(( elem )=> {
      // da's header covers the top of the section containing the fields which means
      // sometimes it blocks nodes from clicks. Scroll item to the bottom instead.
      // Note: I'm not sure how we'd get in here if `elem` didn't exist, but
      // I once got an error here that I couldn't read `.disabled` of `null`.
      if ( elem && !elem.disabled ) {
        elem.scrollIntoView(false);
        return elem.disabled;
      } else {
        return false;
      }
    });

    // If field is disabled, don't set it yet
    if ( disabled ) { return row_used; }

    if ( session_vars.get_debug() ) {
      let name = await handle.evaluate(( elem ) => {  // Not using this right now
        try { elem.nextSibling.style.background = 'Khaki'; }
        catch(err){ elem.style.background = 'Khaki'; }
        return elem.getAttribute('for') || elem.getAttribute('name'); 
      });
      await time.waitForTimeout( 400 );
    }

    // We use the last match. We wrote a warning for the user if there were
    // multiple matches in the story that the last value will be used. In future,
    // Steps will be able to set this data gradually and we don't want the developer
    // to get confused thinking that an earlier Step was used instead of a later one.
    let row = matching_input_rows[ matching_input_rows.length - 1 ];
    let answer = row.value;

    // Will implement `was_used` in cases as they come along. For now, this is
    // necessary for file uploads to be as flexible as any other Story Table row.
    let was_used = await scope.funnel_the_answer( scope, { handle, answer, field });
    if ( was_used === false ) { row = null; }

    return row;
  },  // Ends scope.setVariable()

  get_handle_from_field: async function ( scope, { field }) {
    /** Get the element's puppeteer handle using the field's selector. */
    log.debug({ code: `ALK0133`, },
      `scope.get_handle_from_field() field.selector:`, field.selector
    );
    let handle = await scope.page.evaluateHandle(( selector ) => {
      let elem = document.querySelector( selector );
      // If the element has a sibling that's a label, we need to
      // interact with that label instead.
      if ( elem && elem.nextSibling && elem.nextSibling.tag === `label` ) {
        return elem.nextSibling;
      } else { return elem; }
    // Pass in the selector as an argument
    }, field.selector );

    return handle;
  },  // Ends scope.get_handle_from_field()

  get_custom_datatype: async function( scope, { handle }) {
    /** If this is part of a custom datatype, returns an element,
    *    otherwise returns null. */

    let custom_datatype = await handle.evaluate(( elem )=> {
      // If the element is in a form group**, then extract the form group's
      // datatype value.
      // ** For now the only custom datatype we have is in a form group. In
      // future we should look into what happens with a `fieldset` for
      // `choices:`, etc.
      let custom_datatype = null, matches = null;
      if (elem) {
        let group = elem.closest( `.da-form-group` );
        if ( group && group.className ) {
          matches = ` ${ group.className } `.match(/da-field-container-datatype-([^ ]+) /);
        }
        if ( matches ) {
          custom_datatype = matches[1];
        }
      }
      return custom_datatype;
    });

    return custom_datatype;
  },  // Ends scope.is_custom_datatype()
  
  funnel_the_answer: async function( scope, { handle, field, answer }) {
    /** Use the tag or custom datatype to funnel the answer to the right
    *    field. Pages without a handle should pass in `null` for the
    *    handle.
    */

    let custom_datatype = null;
    // Pages with elements like `canvas` for signatures won't have a handle
    // to pass in. They should pass in `null` for the handle and shouldn't
    // need a handle in order to function.
    if ( handle !== null ) {
      // Get the element of that custom type if it exists
      custom_datatype = await scope.get_custom_datatype( scope, { handle });  
    }

    let row_was_used = true;
    // If there is a custom datatype function available, use it to set the field
    if ( scope.setCustomDatatype[ custom_datatype ] !== undefined ) {
      // Set da package custom fields. TODO: find `custom_handle` in the setter?
      let custom_handle = await handle.evaluateHandle(( elem )=> { return elem.closest( `.da-form-group` ) });
      row_was_used = await scope.setCustomDatatype[ custom_datatype ]( scope, { handle: custom_handle, answer });
    } else {
      // If no custom datatype, set a regular field

      // Skip hidden fields. When a `show if` date field is above a combobox,
      // interacting with the hidden field causes the date field to open its
      // calendar which blocks input to the combobox
      if ( field.type === `hidden` ) {
        row_was_used = false;
      } else {
        row_was_used = await scope.enter_answer[ field.tag ]( scope, { handle, answer });
      }
    }  // ends if custom datatype

    return row_was_used;
  },  // Ends scope.funnel_the_answer()

  // Handle setting values for da custom datatypes. E.g. `da-field-container-datatype-BirthDate`
  // TODO: Make this more easily extensible.
  // TODO: Just put this in `scope.enter_answer`? Find the custom handle in the setter itself.
  setCustomDatatype: {
    al_date: async function ( scope, { handle, answer, is_past }) {
      /* Given a date of the format 'mm/dd/yyyy' and the handle of the
      * custom field container, sets an AssemblyLine three-part date's
      * field values. */

      // If it doesn't have the right format
      if ( answer === null || !answer.includes(`/`) ) {
        // Return field unused.
        reports.addToReport( scope, {
          type: `warning`,
          code: `ALK0134`,
          value: `Invalid date. Value given: "${ answer }".`
        });
        return false;
      }

      let date_parts = answer.split(`/`);
      let fields = await handle.$$(`select, input:not([type="hidden"])`);
      for ( let field_i = 0; field_i < fields.length; field_i++ ) {
        let field = fields[ field_i ];

        if ( session_vars.get_debug() ) {
          await field.evaluate( elem => { elem.style.background = `Khaki`; });
        }

        if ( field_i === 0 ) {
          // Set the month
          await field.select( date_parts[ 0 ] );
        } else {
          // Set the day or year
          await scope.setText( scope, {
            handle: field,
            answer: date_parts[ field_i ]
          });
          await handle.press(`Tab`);
        }

      }  // For each field

      await scope.afterStep( scope );
      return true;
    },  // Ends scope.setCustomDatatype.al_date()

    BirthDate: async function ( scope, { handle, answer }) {
      /** Given a date of the format 'mm/dd/yyyy' and the handle of the
      * custom field container, sets the ALToolbox custom birthdate
      * field values. */
      answer = await scope.today_to_date(scope, { date: answer });
      await scope.setCustomDatatype.al_date( scope, { handle, answer })
    },  // Ends scope.setCustomDatatype.BirthDate()

    ThreePartsDate: async function ( scope, { handle, answer }) {
      /** Given a date of the format 'mm/dd/yyyy' and the handle of the
      * custom field container, sets the ALToolbox custom ThreePartsDate
      * field values. */
      answer = await scope.today_to_date(scope, { date: answer });
      await scope.setCustomDatatype.al_date( scope, { handle, answer })
    },  // Ends scope.setCustomDatatype.ThreePartsDate()

  },  // ends setCustomDatatype {}

  enter_answer: {
    button: async function ( scope, { handle, answer }) {
      // For ambiguous tap discussion, see https://github.com/SuffolkLITLab/ALKiln/issues/1127
      await scope.tapElementAndNavigate( scope, { elem: handle });
      return true;
    },
    a: async function ( scope, { handle, answer }) {
      // For ambiguous tap discussion, see https://github.com/SuffolkLITLab/ALKiln/issues/1127
      await scope.tapElementAndNavigate( scope, { elem: handle });
      return true;
    },
    textarea: async function ( scope, { handle, answer }) {
      await scope.setText( scope, { handle, answer });
      await scope.afterStep(scope);  // No showifs for this one?
      return true;
    },
    select: async function ( scope, { handle, answer }) {
      // Note: I don't remember what's really going on in here.

      // A dropdown's option value can be one of two things
      // Try to find the element using the first value

      // TODO: Can we somehow pass in a `answer` that is encoded correctly since
      // we're getting the fields from the DOM to begin with? We'll probably
      // need another prop because we need the `option` human value to
      // match the story table

      // TODO: Change this to search in the actual handle instead of just $
      // There could be multiple fields on the page with the same option
      // values.
      // let option = await handle.$(`option[value="${ answer }"]`);
      let option = await scope.page.$(`option[value="${ answer }"]`);
      if ( option ) {
        await handle.select( answer );  // And use that value to set it

      // If that literal value isn't on the page, it should be a base64 encoded value
      // TODO: Can these be double encoded? Can they be encoded like objects?
      } else {
        let base64_name = toBase64( answer );
        await handle.select( base64_name );
      }
      
      await scope.afterStep(scope, { waitForShowIf: true });
      return true;
    },
    canvas: async function ( scope, { handle, answer }) {
      await scope.draw_signature( scope );
      await scope.afterStep( scope );
      return true;
    },
    input: async function ( scope, { handle, answer }) {
      /* Set value of some `input` element to the given value. */
      let row_was_used = true;

      let type = await handle.evaluate( elem => {
        if (elem) {
          return elem.getAttribute('type'); 
        } else {
          return 'text';
        }
      });
      if ( type === `radio` || type === `checkbox` ) {

        let [label] = await handle.$$(`xpath/.//following-sibling::label`);
        
        if ( session_vars.get_debug() ) {
          if ( answer.toLowerCase() === 'false' ) { await label.evaluate( elem => { elem.style.background = 'tomato'; }); }
          else { await label.evaluate( elem => { elem.style.background = 'teal'; }); }
          let name = await label.evaluate( elem => { return elem.getAttribute('for'); });
        }

        if ( type === `radio` ) {
          await label.evaluate( elem => { return elem.click(); });
        } else {
          await scope.setCheckbox( scope, { label, answer });
        }

        await scope.afterStep(scope, { waitForShowIf: true });
        
      } else if ( type === `file` ) {
        row_was_used = await scope.upload_files( scope, { handle, answer });
        await scope.afterStep(scope, { waitForShowIf: true });

      } else if (type == `date`) {
        let answer_date = await scope.today_to_date(scope, { date: answer });
        await scope.setText( scope, { handle, answer: answer_date });
        await handle.press(`Tab`);
        await scope.afterStep(scope, { waitForShowIf: true });
        
      } else if (type == `time`) {
        // Authors should enter the time like 12:34 PM, but we shouldn't type ":", space, or M.
        let answer_time = answer.replace(":", "").replace(" ", "").replace("M", "");
        await handle.focus();
        let delay = 0;
        if ( session_vars.get_debug() ) { delay = 25; }
        await handle.type( answer, { delay });
        await handle.press(`Enter`);
        await scope.afterStep(scope, { waitForShowIf: true });
      } else {
        await scope.setText( scope, { handle, answer });
        await handle.press(`Tab`);
        await scope.afterStep(scope, { waitForShowIf: true });
      }

      return row_was_used;
    },  // Ends scope.enter_answer.input()
    hidden: async function ( scope, { handle, answer }) {
      // Do nothing. The only way the code should get here is if
      // this wasn't a custom datatype we can handle.
      // If we were to write a message, I don't know what we can
      // write - this may be a different custom datatype or this
      // could be a special da field that we shouldn't worry the
      // dev about at all.
      return;
    },

  },  // ends scope.enter_answer()

  today_to_date: async function ( scope, { date }) {
    /** Return `date` or, if the date is specified in the format
    *   "today" or "today + 2" or "today-1", return a date of the format
    *   "mm/dd/yyyy".
    * 
    * @param scope { obj } REQUIRED. Object with test state.
    * @param date { str } REQUIRED. Input from the developer.
    * 
    * @returns { str } `date` or "today" math as date str
    * 
    * WARNING: If the developer is counting on date boundaries to trigger
    *   other logic then timezone differences may interfere with that. They
    *   should:
    * 
    *   1. Test with a day well within the date range they're testing instead
    *   of near a boundary. For example, test 8 days from now instead of 10.
    *   This is because their test may run around 12am and thus be vulnerable
    *   to failure.
    *   2. Warn the user explicitly and let them know when they need to file by
    *   in case the user doesn't know and files a few days from the day they filled
    *   out the form.
    */
    let valid_date = date;
    if (date.indexOf(`today`) !== -1) {
      // Find out how many days to add/subtract
      let date_delta = date.replace(/\s/g, '');
      date_delta = date_delta.match(/today([+-]\d+)?/)[1];
      date_delta = date_delta == undefined ? 0 : date_delta;
      date_delta = parseInt(date_delta);
      // Get today's date
      valid_date = new Date(); 
      // Add/subtract required number of days
      valid_date.setDate(valid_date.getDate() + date_delta);
      // Convert to the docassemble date field format: mm/dd/yyyy
      // Reference: https://gomakethings.com/setting-a-date-input-to-todays-date-with-vanilla-js/
      valid_date = ((valid_date.getMonth() + 1).toString().padStart(2, 0) + '/' + 
                     valid_date.getDate().toString().padStart(2, 0) + '/' +
                     valid_date.getFullYear().toString());
    }
    return valid_date;
  },  // Ends scope.today_to_date()

  find_files: async function( scope, {to_find_names}) {
    /** Returns a list of paths to the sources folder associated
    *    with the given list of file names.
    * 
    * @param to_find_names { [str] } List of file names
    * 
    * @returns { [str] } sources folder paths
    */
    // First make sure the list of files was defined. Don't remove spaces yet -
    // allow a typo where someone forgot to include a space after a comma.
    // TODO: wish we had the var name here that folks are trying to set
    if ( to_find_names.length === 0 ) {
      reports.addToReport( scope, {
        type: `warning`,
        code: `ALK0135`,
        value: `Your Step is missing the names of which file(s) to use.`
      });
      return [];
    }

    let sources_dirs = session_vars.get_sources_paths();
    // Get the full paths of all the existing files
    let paths = [];
    let missing_files = [];  // For any user warnings
    for ( let name of to_find_names ) {

      let trimmed_name = name.trim();
      let matching_paths = [];
      // Look for the file in all "sources" folders
      for ( let one_dir of sources_dirs ) {
        let new_paths = fg.sync(
          [ `${ one_dir }/${ trimmed_name }` ],
          { suppressErrors: true }
        );
        matching_paths.push( ...new_paths );
      }

      if ( matching_paths.length === 0 ) {
        missing_files.push( trimmed_name );
      } else {
        paths.push( ...matching_paths );
      }
    }  // ends for each file

    if ( missing_files.length > 0 ) {
      reports.addToReport( scope, {
        type: `warning`,
        code: `ALK0136`,
        value: `ALKiln could not find "${ missing_files.join('", "') }" in the folder(s) at "${ sources_dirs.join('", "') }".`
      });
    }

    // If all files missing, return an empty array
    if ( missing_files.length === to_find_names.length ) {
      return [];
    }
    return paths;
  },  // Ends scope.find_files()

  upload_files: async function ( scope, { handle, answer }) {
    /* Try to upload one or more files to a file-type input field.
    *    Does not submit, so no danger of timeout with server reload.
    * 
    * Returns whether the row was used or not.
    */

    // First make sure the list of files was defined. Don't remove spaces yet -
    // allow a typo where someone forgot to include a space after a comma.
    let to_find_names = answer.split(`,`);
    let paths = await scope.find_files(scope, {to_find_names});
    if ( paths.length == 0 ) {
      // The row wasn't used
      return false;
    }

    // ✏️ The code below is a great indication that Log and `reports`
    //   architecture may be less than ideal, though js doesn't help.

    // TODO: Pass in a promise aborter to page.evaluate() if possible, though
    //   it's not completely necessary. If the gobal `setTimeout` fires then the
    //   `evaluate` won't be far behind. They both use about the same timeout
    //   duration.
    let finish_uploading = handle.evaluate( async function (
      elem, timeout, answer
    ) {
      return new Promise (( resolve, reject ) => {
        /**
         * Resolve when upload completes. Logging in here will log to the hidden
         *   browser. Must instead pass information out with `resolve`.
         * 
         * Warn about uploading the same file multiple times. It won't protect
         * against accidentally uploading same file to a different field.
         * */

        // If elem.files, the author has previously set this field. Warn them.
        // Example prev_filenames: "C:\\fakepath\\name_of_file.png"
        let prev_filenames = [];
        let shared_names_list = [];
        let all_matched = true;
        for ( let file_obj of elem.files ) {
          let filename = file_obj.name.slice( 12, file_obj.name.length );
          prev_filenames.push( filename );
          // May over-match with names that end the same way
          if ( answer.includes( filename ) ) {
            shared_names_list.push( filename );
          } else {
            all_matched = false;
          }
        }

        let result = {
          ok: false, prev_filenames, type: null,
          code: `ALK0283`, level: `info`, msgs: [], error: null,
        };

        if (( prev_filenames?.length || 0) > 0 ) {
          result.level = `warn`;  // log level
          result.type = `warning`;  // report type
          let shared_names = shared_names_list.join(`", "`);

          if ( shared_names_list.length > 0 ) {
            if ( all_matched ) {
              result.code = `ALK0284`;
              result.msgs.push(`Previously, you uploaded these files to this field: "${ answer }". Just now you tried to upload these files to this field: "${ shared_names }". Those names closely match. Did you mean them to be different?`);
            } else {
              result.code = `ALK0285`;
              result.msgs.push(`Previously, you uploaded these files to this field: "${ answer }". Just now you tried to upload these files to this field: "${ shared_names }". Some of those names closely match. Did you mean them to be different?`);
            }
          } else {
            result.code = `ALK0286`;
            result.msgs.push(`You already uploaded some files to the current field. Did you mean to do that?`);
          }
        }

        let timeout_id = null;
        let resolve_on_change = function() {
          // bootstrap-fileinput starts reading
          result.ok = true;  // May contain warnings
          clearTimeout( timeout_id );
          result.msgs.push(`Started uploading these files: "${ answer }"`);
          resolve( result );
        };

        timeout_id = setTimeout(() => {
          elem.removeEventListener(`change`, resolve_on_change );
          result.level = `throw`;
          result.type = `error`;
          result.code = `ALK0281`;
          // Discuss: Will the trace be confusing from here?
          result.msgs.push(`It took more than ${( timeout - 100 )/1000 } seconds to try to upload the file(s) "${ answer }".`);
          // ⚠️ Unable to pass Error out of page.evaluate. Must use string.
          result.error = `Timeout error: It took too long to upload the files.`;
          resolve( result );
        }, timeout );

        elem.value = null;
        elem.addEventListener(`change`, resolve_on_change );
      });  // ends Promise

    }, scope.timeout - 100, answer );  // ends page.evaluate()

    await handle.uploadFile(...paths);

    // Wait for upload to finish. If already done, execution will continue
    let { ok, type, level, code, error, msgs } = await finish_uploading;

    let report_vals = msgs;
    if ( error ) {
      // ⚠️ Unable to get Error out of page.evaluate. Must create it here.
      error = new Error( error );
      report_vals.push( error );
    }
    if ( type !== null ) {
      reports.addToReport(scope, { type, code, value: report_vals.join(`\n`) });
    }

    // The ternary calls, but the need for it smells like bad code to me.
    let log_type = `debug`;
    if ( level === `throw` ) { log_type = `throw`; }
    log[ log_type ]({ code, level, error, context: `file_upload`}, ...msgs );

    // LLM Claude (version?) description: While the bootstrap-fileinput is
    //   reading, it disables the input, adds `is-locked` to its container
    //   (lock()), and adds `file-thumb-loading` (_toggleLoading("show")). We'll
    //   wait till these are gone. See GitHub #1125. @plocket tested these
    //   classes out and said they seem legit.
    await scope.page.waitForFunction(
      ( el ) => {
        const container = el.closest(`.file-input`);
        return (
          !el.disabled
          && !( container?.classList?.contains?.(`is-locked`)
            || container?.classList?.contains?.(`file-thumb-loading`)
        ));
      },
      { timeout: scope.timeout - 100 },
      handle,
    );

    log.debug({ code: `ALK0297`, context: `file_upload`, level: `info`, },
      `Finished uploading files`
    );

    // Return whether successfully used row
    return ok;
  },  // Ends scope.upload_files()

  setCheckbox: async function ( scope, { label, answer }) {
    // Depending on the current value/status of a checkbox and the desired
    // value to set, either taps the checkbox or leaves it alone.
    // The native input is the source of truth. docassemble versions >= 1.10
    // may omit aria-checked from labels, including for preselected checkboxes.
    let status = await label.evaluate( elem => {
      if ( elem.control && elem.control.type === `checkbox` && typeof elem.control.checked === `boolean` ) {
        return String( elem.control.checked );
      }
      return elem.getAttribute('aria-checked');
    });
    if ( answer.toLowerCase() !== status ) {
      await label.evaluate( elem => { return elem.click(); });
    }
  },  // Ends scope.setCheckbox()

  setText: async function ( scope, { handle, answer }) {
    /** Set text in some kind of field (input text, input date, textarea, etc.) */
    const typing_cutoff = 300;
    const slice_value = -3;

    // Deleting preexisting text here is slower, but more clear and maintainable
    await handle.evaluate(( elem ) => { elem.value = ``; });

    let is_ajax = await handle.evaluate(( elem, text, typing_cutoff, slice_value ) => {
      // For long strings or ajax comboboxes, set the value of the field to
      // most of the text. This will be faster in those cases.
      is_ajax = elem.className.includes(`da-ajax-combobox`);

      if ( is_ajax || text.length > typing_cutoff ) {
        elem.value = text.slice(0, slice_value);  // .slice(0, -3)
      }

      return is_ajax;
    }, answer, typing_cutoff, slice_value );

    // Interact like a "human" in all cases.
    await handle.focus();

    // For long strings or ajax comboboxes, where we have set most of the text
    // already, add a good pause for the field to detect the interaction.
    if ( is_ajax || answer.length > typing_cutoff ) {
      const to_type = answer.slice( slice_value );  // .slice(-3)
      await handle.type( to_type, { delay: 100 });
    } else {
      // Otherwise type the whole string with 0 delay
      await handle.type( answer );
    }
  },

  draw_signature: async function ( scope, name ) {
    /* On a signature page, there should only be a single signature canvas
    * and a continue button. Draw in the #dasigcanvas element. `<canvas>`
    * takes a while to load. */
    let canvas = await scope.page.waitForSelector( `#dasigcanvas` );
    let msg = `Could not find a signature field.`;
    if ( !canvas ) { reports.addToReport(scope, { type: `error`, code: `ALK0137`, value: msg }); }
    expect( canvas, msg ).to.not.be.null;

    // Provides functionality to draw name arg on canvas
    if (name !== undefined) {
      await scope.page.$eval(`#dasigcanvas`, (canvas, name) => {
        const ctx = canvas.getContext("2d");
        ctx.font = "24px serif";
        ctx.fillText(name, 10, 50);
      }, name);
    }
    let bounding_box = await canvas.boundingBox();
    // We draw the dot because it allows the developer to tap continue
    // Docassemble does not allow to tap continue unless the user interacts with the canvas
    let pen_x = (bounding_box.x + bounding_box.width / 2) + Math.random() * 50;
    let pen_y = (bounding_box.y + bounding_box.height / 2) + Math.random() * 50;
    await scope.page.mouse.move( pen_x, pen_y );
    await scope.page.mouse.down();
    // await scope.page.mouse.move(1, 1);  // Too big? Wait a while before drawing?
    await scope.page.mouse.up();
  },
  
  get_page_id: async function ( scope ) {
    /** Return the current page's docassemble `question` block ID or `null`
     *
     * Note: The ID is already sanitized by docassemble.
     *
     * @param {object} scope - Tests state object
     * @param {object} scope.page - puppeteerjs page object
     *
     * @returns {null | string}
     * */
    let question_id_match = await scope.page.$eval(`body`, function (elem) {
      return elem.className.match(/question-([^ ]+)/);
    });
    if ( question_id_match !== null ) {
      return question_id_match[ 1 ];
    }
    return null;
  },

  to_docassemble_sanitized_id: function ( risky_id ) {
    /** Return a version of `risky_id` that's sanitized the same way docassemble
     *    sanitizes its IDs to turn them into HTML class names in python:
     *      re.sub(r'[^A-Za-z0-9]+', '-', interview_status.question.id.lower())
     *    (reference needed)
     *
     * @param {string} risky_id - The un-sanitized id
     *
     * @returns {string} - Sanitized id
     * */
    return risky_id.toLowerCase().replace(/[^A-Za-z0-9]+/g, '-');
  },

  examinePageID: async function ( scope, page_id = `` ) {
    /** Looks for a sanitized version of the question id as it's written
     *     in the .yml. docassemble's way in python:
     *     re.sub(r'[^A-Za-z0-9]+', '-', interview_status.question.id.lower())
     * 
     * TODO: Replace use of this method with refactored functionality in
     *   `current_id_matches`, `id_as_class_name`, and
     *   `current_page_id_class_name`
     * 
     * @param {Object} scope - Tests state object
     * @param {Object} obj - Named arguments
     * @param {str} obj.id_to_match - A docassemble page id, possibly in .yml
     *   format
     * 
     * @returns { question_has_id: bool, id: str, id_matches: bool }
     * */
    // let id_to_match = page_id.toLowerCase().replace(/[^A-Za-z0-9]+/g, '-');
    let id_to_match = await scope.id_as_class_name( scope, { page_id });
    let current_id = await scope.current_page_id_class_name( scope );
    let question_has_id = !!current_id || false;
    let id_matches = id_to_match === current_id;
    return { id: current_id, question_has_id, id_matches };
  },  // Ends scope.examinePageID()

  // TODO: Rename var_data to input_data?
  // Note: Totally different from `enter_answer` (which is singular)
  // TODO: If a step triggers this and is not able to set a value, should it error?
  // TODO: Rename to setFieldsOfOnePage? setPageFields?
  setFields: async function ( scope, {
    var_data=[],
    ensure_navigation=true,
    ensure_all_vars_used=false
  }) {
    /** Non-recursive function to set as many variables as possible before
    * continuing to the next page. Important to avoid recursion because of async ops.
    * If it's not data in a table, the code can be more permissive about some input.
    * 
    * @param var_data {arr} - Array of objects containing names of variables, what
    *     value to set them to, and possibly what the page's trigger variable is. Or empty.
    * @param ensure_navigation {bool} [true] - Default true. If true, presses continue button
    *     if navigation is not triggered another way.
    * @param ensure_all_vars_used {bool} [false] = Default false. If true, errors if any
    *     object in var_data is not used during running of this function.
    * 
    * @returns {Object} obj - Named return values
    * @returns {bool} obj.was_found - True if the check found any errors
    * @returns {bool} obj.ok - False if the check found any errors. Discuss:
    *   Should we only use `ok` for internal errors?
    * @param {user|system} obj.type - "user" with invalid answers, "system"
    *   with da or AL server errors
    * @param {[ElementHandle]} obj.error_handles - List of puppeteer element
    *   handles the check found. There can be multiple invalid answer elems.
    * */
    log.debug({ code: `ALK0221`, before: `\n~~~~~~~~~~~~~~\n`, },
      `Starting scope.setFields()`
    );

    let error_data = null;

    let id = await scope.log_and_update_if_new_page_id( scope );

    let html = await scope.page.content();
    // These are the fields on the current page. Their handles should all exist.
    let fields = await scope.getAllFields( scope, { html: html });

    // Avoid setting hidden fields, but when you set a field, other fields on
    // the screen may be revealed and then need to be set, so loop through
    // again until nothing more can be set.
    let something_new_was_set = true;  // So loop can start
    while ( something_new_was_set ) {
      something_new_was_set = false;  // start fresh
      // Go through each field on the page, seeing if we can set its variable
      for ( let field of fields ) {

        // Avoid setting a field multiple times
        if ( field.was_set ) { continue; }
        // Avoid navigating in this `while`. Will do this later so we get to
        // set all fields in here first. TODO: Can links (<a>) set vars?
        if (
          scope.is_button_ish( scope, { field }) && field.type === `submit`
        ) { continue; }

        // Try to set other types of fields
        let row_used = await scope.setVariable( scope, { field, var_data });
        if ( row_used ) {

          something_new_was_set = true;
          field.was_set = true;
          reports.addToReport(scope, {
            type: `row info`,
            code: `ALK0139`,
            value: `${ reports.convertToOriginalStoryTableRow(scope, { row_data: row_used }) }`
          });

          // Accumulate number of times this row was used. Esp important for `.target_number`
          await scope.increment_row_use( scope, { row: row_used });

          log.stdout({}, `\x1b[36m${ '*' }\x1b[0m`);  // assumes var was set if no error occurred
        }
      }  // ends for every non-submit-button field on the page
    }  // ends while fields are still being set

    if ( session_vars.get_debug() ) { await time.waitForTimeout(2000); }

    // Press a continue button with a story table variable name if it exists
    let navigated = false;
    for ( let field of fields ) {
      // All other fields should have been set
      if ( scope.is_button_ish( scope, { field }) && field.type === 'submit' ) {
        let page_url = await scope.page.url();
        let row_used = await scope.setVariable( scope, { field, var_data, });
        if ( row_used ) {

          reports.addToReport(scope, {
            type: `row info`,
            code: `ALK0140`,
            value: `${ reports.convertToOriginalStoryTableRow(scope, { row_data: row_used }) }`
          });

          // Esp important for `.target_number`
          await scope.increment_row_use( scope, { row: row_used });
          ({ error_data, navigated } = await scope.wait_until_continued( scope, {
              url: page_url, id
          }));

          // pressed button to set var successfully
          log.stdout({}, `\x1b[36m${ 'v' }\x1b[0m`);
          break;

        }  // ends if row_used
      }  // ends if button submit
    }  // ends for buttons in fields

    // If all table rows must be used and any table row was not, error
    if ( ensure_all_vars_used ) {
      for ( let row of var_data ) {
        if ( row.times_used === 0 ) {
          let source_row = row;
          // TODO: Make the row object flatter so we don't need to dig in this way
          if ( row.source ) { source_row = row.source; }
          let original_row = source_row.original;
          let { id } = await scope.examinePageID( scope, 'none to match' );
          let msg = `In a linear Step all the values you give MUST be filled in, but ALKiln was unable `
            + `to find a field on the page with the "${ id }" for the variable "${ original_row.var }" that `
            + `could be set to "${ original_row.value }". Alternatively, you`
            + ` may have duplicate rows in your table. See this Scenario's HTML`
            + ` file for details.`;
          let err_msg = reports.addToReport(scope, { type: `error`, code: `ALK0141`, value: msg });
          throw err_msg;
        }
      }
    }

    // If didn't already press a continue button, press one now.
    if ( !navigated && ensure_navigation  ) {
      // All fields on this page should have been taken care of already
      let page_url = await scope.page.url();
      error_data = await scope.continue( scope );

      navigated = true;
      log.stdout({}, `\x1b[36m${ '>' }\x1b[0m`);  // continued successfully automatically
    }  // ends if !navigated && ensure_navigation

    if ( navigated && scope.check_all_for_a11y ) {
      let { passed } = await scope.checkForA11y(scope);
      if (!passed) {
        scope.passed_all_for_a11y = false;
      }
    }

    log.debug({ code: `ALK0288`, context: `scenario`, level: `note`,
      before: `\n~~~~~~~~~~~~~~\n` }, `Finished scope.setFields()`
    );
    return error_data;
    // TODO: Maybe we should return something else or something in addition about used vars
  },  // Ends scope.setFields()

  is_button_ish: function ( scope, { field = null }) {
    /**
     * Return true if the field is similar enough to a button, else false. This
     *   does NOT determine whether the field submits the form, but does
     *   assume the intention is navigation.
     * 
     * Discuss: Use "btn" class as well?
     * 
     * @param {Object} scope - Tests state object
     * @param {Object} field - One field from `.getAllFields()`
     * 
     * @returns bool
     * */
    if ( field.tag === `button`
          || field.selector.includes(`role="button"`)
          || field.selector.includes(`.dasigsave`)
          || field.selector.includes(`.daquestionactionbutton`)
       ) { return true; }
    return false;
  },

  log_and_update_if_new_page_id: async function ( scope ) {
    /**
     * Log the page id if we're on a new page. Abstracting this avoids adding
     *   multiple log codes.
     * 
     * Discuss: This triggers 2 puppeteer evals. Only 1 is really necessary. How
     *   many pages id checks would make that speed hit matter? Consider copying
     *   `.current_id_matches()` code in here to get the id just once.
     * 
     * @param {Object} scope - Tests state object
     * 
     * @returns {str} - the current page .yml id as an HTML class
     * */
    let ids_match = await scope.current_id_matches( scope, {
      id_to_match: scope.page_id
    });
    if ( !ids_match ) {
      let new_id = await scope.current_page_id_class_name( scope );
      reports.addToReport(scope, { type: `page_id info`, code: `ALK0138`, value: `${ new_id }`, });
      scope.page_id = new_id;
    }
    return scope.page_id;
  },

  current_id_matches: async function ( scope, { id_to_match=`` }) {
    /**
     * Returns true if the given docassemble page id matches the current page id
     * 
     * @param {Object} scope - Tests state object
     * @param {Object} obj - Named arguments
     * @param {str} obj.id_to_match - A docassemble page id, possibly in .yml
     *   format
     * 
     * @returns {bool} - true if the ids match, otherwise false. Missing ids will match.
     * */
    let class_to_match = scope.id_as_class_name( scope, { page_id: id_to_match });
    let current_id_class = await scope.current_page_id_class_name( scope );
    return class_to_match === current_id_class;
  },

  id_as_class_name: function ( scope, { page_id=`` }) {
    /**
     * Converts a given page id string (possibly originating from the interview
     *   .yml) as a class name as docassemble does, then returns that value.
     *   This is useful because the .yml page id is included in the DOM as a
     *   class name. docassemble's python code:
     * 
     *     re.sub(r'[^A-Za-z0-9]+', '-', interview_status.question.id.lower())
     * 
     * @param {Object} scope - Tests state object
     * @param {Object} obj - Named arguments
     * @param {str} obj.page_id - A docassemble page id, possibly in .yml format
     * 
     * @returns {str | null} - the given str as a docassemble-formatted
     *   HTML class name or `null` if `page_id` is not a string.
     * */
    return page_id?.toLowerCase?.().replace(/[^A-Za-z0-9]+/g, `-`) || null;
  },

  current_page_id_class_name: async function ( scope ) {
    /**
     * Returns the current page id as an HTML class name or null if missing
     * 
     * @param {Object} scope - Tests state object
     * 
     * @returns {str | null} - Current page id as a class name or `null` if none
     *   exists
     * */
    // `.className` is a space-sparated list of the node's classes
    let possible_id_classes = await scope.page.$eval(`body`, function (elem) {
      return elem.className
    });
    let id_matches = possible_id_classes?.match(/question-([^ ]+)/);
    return id_matches?.[1] || null;
  },

  increment_row_use: async function ( scope, { row }) {
    /** Accumulate number of times this row was used. Esp important for `.target_number`.
    *   Mutates `row` and its props. */

    // Increment the number of times a row itself was used.
    row.times_used += 1;

    // Increment the times a row was used for a particular variable.
    // TODO: check if we need this initial default assignment.
    if ( !row.used_for ) { row.used_for = {}; }
    // TODO: check if we need this initial default assignment.
    if ( row.used_for[ row.var ] ) {
      row.used_for[ row.var ] += 1;
    } else {
      row.used_for[ row.var ] = 1;
    }

    // If this is an artificial row, increment its source row as well. This may
    // be one of multiple artificial rows and the source row will need to be
    // incremented for each of its artificial rows.
    // Right now, this is only used for `target_number` rows.
    if ( row.source ) {
      // For each artificial row, increment the total number of times its
      // source row was used.
      row.source.times_used += 1;

      // Indicate which of the artificial rows was incremented (this one).
      // TODO: check if we need this initial default assignment.
      if ( row.source.used_for[ row.var ] ) {
        row.source.used_for[ row.var ] += 1;
      } else {
        row.source.used_for[ row.var ] = 1;
      }
    }  // ends if there's a source row
    
  },  // Ends scope.increment_row_use()


  ensureSpecialRows: async function ( scope, { var_data, from_story_table=true }) {
    /* Given a list of variable data objects, add more objects or mutate
    *    row objects under special circumstances:
    * - `.target_number` will create `.there_are_any` and `.there_is_another` rows.
    *    If they're unused in the end, that's fine.
    * - `.there_is_another` with a value of True in a Story Table is invalid and
    *    will be neutralized.
    * 
    * To learn the bigger picture, see "docs/story_tables.md"
    */
    let enhanced_var_data = [...var_data];
    for ( let var_datum of var_data ) {

      if ( from_story_table && var_datum.var.match( /\.target_number$/ )) {

        // This is a row created by us, not by the user
        let artificial = true;

        // Add `.there_are_any` value depending on `.target_number` value.
        // If the dev has also created a `.there_are_any` row, that will come
        // first in the table and will be overriden by this later artificial row.
        // TODO: Document this for devs as this behavior might confuse folks
        // who accidentally include both and have conflicting values
        // for each of them.
        let var_name_any = var_datum.var.replace( /\.target_number$/, `.there_are_any` );

        let there_are_any = {
          artificial,
          // For now this is very nested. We may flatten in the future.
          ...var_datum,
          // `source` is acting as the accumulator of the row use here
          source: var_datum,
          var: var_name_any,
          // devs are supposed to use the right `trigger` name, but they might not.
          // Of course, this too might be the wrong trigger name, but there's no way to
          // know that and it's unlikely.
          // TODO: Make sure this is documented.
          trigger: var_datum.trigger.replace( /\.target_number$/, `.there_are_any` ),
          used_for: {},
        };
        there_are_any.used_for[ var_name_any ] = 0;

        // This creation function is run at the beginning of every page.
        // If this is the first page and the `target_number` source row
        // has just been created, it won't have this sub-accumulator yet,
        // so create them. Otherwise, don't override its current value.
        if ( var_datum.used_for[ var_name_any ] === undefined ) {
          var_datum.used_for[ var_name_any ] = 0;
        }

        // If `target_number` is 0, there are none of this item
        if ( parseInt(var_datum.value) <= 0 ) {
          there_are_any.value = `False`;
        // Otherwise, there's at least one item
        } else if ( parseInt(var_datum.value) > 0 ) {
          there_are_any.value = `True`;
        }

        // Now both `.target_number` and `.there_are_any` rows exist if needed
        enhanced_var_data.push( there_are_any );

        // Add `.there_is_another` value depending on `.target_number` value.
        // If the dev has also created a `.there_is_another` row, that will come
        // first in the table and will be overriden by this later artificial row.
        // The dev will still get a warning at the start of each page that they've
        // included an invalid `.there_is_another` with a value of `True`.
        // This row might not be needed if `.target_number` is 0, but for now that
        // seems like it would add more logic to read.
        let var_name_another = var_datum.var.replace( /\.target_number$/, `.there_is_another` );

        let there_is_another = {
          artificial,  
          ...var_datum,
          // `source` is acting as the accumulator of the row use here
          source: var_datum,
          var: var_name_another,
          // devs are supposed to use the right `trigger` name, but they might not.
          // Of course, this too might be the wrong trigger name, but there's no way to
          // know that and it's unlikely.
          trigger: var_datum.trigger.replace( /\.target_number$/, `.there_is_another` ),
          used_for: {},
        };
        there_are_any.used_for[ var_name_another ] = 0;

        // This creation function is run at the beginning of every
        // page. If this is the first page and the `target_number`
        // source row has just been created, it won't have these
        // sub-accumulators yet, so create them.
        // Otherwise, don't override their current values.
        if ( var_datum.used_for[ var_name_another ] === undefined ) {
          var_datum.used_for[ var_name_another ] = 0;
        }

        // Use those accumulators to get `True` or `False` for `there_is_another`
        there_is_another.value = await scope.getThereIsAnotherValue(
          scope,
          { row: there_is_another, from_story_table }
        );

        // Now both `.target_number` and `.there_is_another` rows exist if needed
        enhanced_var_data.push( there_is_another );

      // Neutralize a `.there_is_another` row in a story table
      } else if ( from_story_table && var_datum.var.match( /\.there_is_another$/ ) && var_datum.value !== `False`) {
        var_datum.invalid = true;
        // Removing the row will just cause a different error that will take longer to fail and
        // probably add a confusing message to the report, so mutating seems, sadly, more useful.
        var_datum.value = `False`;  // The original value is still preserved
        // Warn the developer not to use `.there_is_another`.
        reports.addToReport( scope, {
          type: `warning`,
          code: `ALK0142`,
          value: 'The attribute `.there_is_another` is invalid in story table tests. Replace it with '
            + '`.target_number` in your `var` and `trigger` columns. Set the `value` to the number of items in '
            + `that list. This test will now set this row's \`value\` to \`False\`. See `
            + `https://suffolklitlab.github.io/docassemble-AssemblyLine-documentation/docs/alkiln/writing/#there_is_another. `
            + `The row data is\n${ JSON.stringify( var_datum.original )}` });
      }  // ends if it's a `target_number` row
    }  // ends for each row

    return enhanced_var_data;
  },  // Ends scope.ensureSpecialRows()

  getThereIsAnotherValue: async function ( scope, { row, from_story_table=true }) {
    /* Given story row-like data as well as whether this is from a table row,
    * return the best guess as to a safe value to set for this round. Give
    * the developer a warning if it's an inappropriate value. Avoid mutation.
    * 
    * Right now this argument should always be a `.target_number` number row from
    *    Story Tables.
    * 
    * To learn the bigger picture, see the docs folder for info about Story Tables.
    */
    let value = row.source.value.toLowerCase();
    let val_to_print = printable_var_value(row); 
    let desired_num = parseInt( value );
    
    // Step stuff. Take into account a lot of possible values
    if ( value.match( /(false|no|unchecked|uncheck|deselected|deselect)/i )) {
      // Should this also contain a warning if this is trying to set `target_number`?
      return `False`;

    } else if ( value.match( /(true|yes|checked|check|selected|select)/i )) {
      if ( from_story_table && !row.artificial ) {
        if ( row.var.match( /\.there_is_another$/ ) ) {
          reports.addToReport( scope, { type: `warning`, code: `ALK0143`, value: `The attribute \`.there_is_another\` is invalid in story table tests. Replace it with \`.target_number\` in your \`var\` column. Set the \`value\` to the number of items in that list. This test will now set this row's \`value\` to \`False\`. See https://suffolklitlab.github.io/docassemble-AssemblyLine-documentation/docs/alkiln/writing/#there_is_another. The row data is\n${ JSON.stringify( row.original )}` });
        } else {
          // If `target_number` is set to True instead of a number
          reports.addToReport( scope, { type: `warning`, code: `ALK0144`, value: `${ val_to_print } value is not a valid value for ${ row.var } here. This test will default to \`False\` to avoid problems.` });
        }
        return `False`;
      } else { return `True`; }
    
    } else if ( isNaN( desired_num )) {  // Story table loop will end
      // I can't figure out how to trigger this warning, so maybe we're
      // already handling everything we need to
      reports.addToReport( scope, { type: `warning`, code: `ALK0145`, value: `${ val_to_print } value is not a valid value for ${ row.var } here. This test will default to \`False\` to avoid problems.` });
      return `False`;

	    // Check that the number of elements in the list hits our desired number.
      // The first time `.there_is_another` is used, it's always the second item
      // the form is asking about (and so forth), so we have to add 1 to this check.

      // Example behavior:
      // For 3 items, press 'yes' on there_is_another 2 times because
      // `.there_are_any` handles the first time.
      // target_number: 3 
      // used_for[ <var_name>.target_number ]: 0 -> `True`, 1 -> `True`, 2 -> `False`
	    } else if ( row.source && row.source.used_for[ row.var ] + 1 >= desired_num) {  // Story table loop will end
      return `False`;
    } else {
      return `True`;
    }  // ends act depending values
  },  // Ends scope.getThereIsAnotherValue()

  is_on_server_still: async function ( scope ) {
    let server_url = session_vars.get_da_server_url();
    return await scope.page.url().startsWith(server_url);
  },

  // throw_if_no_interview_content()?
  has_interview_content: async function ( scope ) {
    /** Return false if there's no element indicating a da interview question,
    *    like a signature page, other fields, or interview text. Assumes that page has already
    *    finished navigating. */
    let elem_da_question = await scope.page.$( `#daMainQuestion` );
    let elem_da_signature = await scope.page.$( `#dasigpage` );
    if ( elem_da_question === null && elem_da_signature === null ) {
      return false;
    } else {
      return true;
    }
  },  // Ends scope.has_interview_content()

  // ⚠️ Keep text of `id=...` unique from others to identify problems better
  wait_until_continued: async function ( scope, {
    url=``, id=`Unknown id`, post_nav_handlers=null
  }) {
    /**
     * Given a url and id of an initial page, attempt to detect navigation.
     *   After the results of the navigation attempt, run the post_nav_handlers.
     * 
     * ‼️ ALWAYS include required critical error handlers in `post_nav_handlers`
     *   that will throw errors. We need the post-navigation handlers in this
     *   order:
     * 
     * 1.(required) A page with a visible system error is a critical error and always
     *   trumps other errors, so it comes first
     * 2. (optional) Invalid answers and other mmore specific handlers trump unspecified
     *   nav errs
     * 3. (required) Navigation attempt that timed out is a critical error that lacks
     *   further information
     * 4. (optional) Unspecified non-navigation catchall comes last
     * 
     * See docs/decisions/017_post_navigation_custom_behavior_2026_10_26.md for
     *   a deeper discussion.
     * 
     * Unfortunately, our navigation detection game is weaksauce. Navigation
     *   detection thoughts: https://github.com/SuffolkLITLab/ALKiln/issues/229
     * 
     * @param {Object} scope - Tests state object
     * @param {Object} kwargs - Named arguments
     * @param {str} kwargs.url - Assumed to be the url of the initial page
     * @param {str} kwargs.id - ID of the initial page
     * @param {[function]} [kwargs.post_nav_handlers] - Functions to handle page
     *   errors like system errors, user errors (invalid answers), and
     *   navigation failure
     * 
     * @returns {Object} kwrvs - Named return values
     * @returns {bool} kwrvs.navigated - True if the interview got to a new page
     * @returns {Object} kwrvs.error_data - Data for any errors found
     * @returns {bool} kwrvs.error_data.was_found - True if the check found any
     *   errors
     * @returns {bool} kwrvs.error_data.ok - False if the check found any errors.
     *   Discuss: Should we only use `ok` for internal errors?
     * @returns {`user`|`system`} kwrvs.error_data.type - "user" with invalid
     *   answers, "system" with da or AL server errors
     * @returns {[ElementHandle]} kwrvs.error_data.error_handles - List of
     *   puppeteer element handles the check found. There can be multiple
     *   invalid answer elements.
     * */
    await scope.log_and_update_if_new_page_id( scope );

    post_nav_handlers ??= [
      scope.throw_on_system_error,
      scope.throw_on_invalid_answers,
      scope.throw_on_non_navigation_timeout,
      scope.throw_on_non_navigation_catchall,
    ];
    scope.throw_if_missing_required_post_nav_handlers( scope, { handlers: post_nav_handlers })

    let initial_id = id;
    let initial_url = url;
    let curr_url = await scope.page.url();
    let error_data = await scope.checkForErrors( scope );

    // Attempt to solve weird race condition issues where page has not properly
    //   continued. May exceed actual current timeout.
    // Discuss: Use a global clock to properly track of remaining time to avoid
    //   scope.timeout - 100 and such? Any such cucumber or puppeteer feature?
    let timed_out = false;  // Lazy timeout?
    let nav_timeout = setTimeout(function(){ timed_out = true }, scope.timeout - 100);
    while ( curr_url === initial_url && error_data.ok && !timed_out ) {
      await time.waitForTimeout( 50 );
      error_data = await scope.checkForErrors( scope );
      curr_url = await scope.page.url();
    }
    clearTimeout( nav_timeout );

    // TODO: Review architecture - can we refactor nav out of global state?
    scope.navigated = curr_url !== initial_url;

    error_data = await scope.checkForErrors( scope );
    if ( !error_data.ok ) {
      for ( let handler of post_nav_handlers ) {
        await handler( scope, { id: initial_id, error_data, timed_out });
      }
    }

    return { error_data, navigated: curr_url !== initial_url };
  },  // Ends scope.wait_until_continued()

  throw_if_missing_required_post_nav_handlers: function( scope, { handlers=[] }={}) {
    /**
     * Return true if the list of functions contains the required handlers,
     *   otherwise throw an internal error.
     * 
     * @param {Object} scope - Tests state object
     * @param {Object} kwargs - Named arguments
     * @param {[func]} kwargs.handlers - List of functions
     * 
     * @returns {bool} - True if function completes successfully
     * */
    let missing_handler_errors = [];
    if ( !handlers.includes( scope.throw_on_system_error ) ) {
      let missing_system_msg = log.debug({ code: `ALK0295`, context: `internal nav_handlers`, level: `error` },
        `ALKiln's internal list of post-navigation handlers must include "scope.throw_on_system_error()"`
      );
      missing_handler_errors.push( missing_system_msg );
    }
    if ( !handlers.includes( scope.throw_on_non_navigation_timeout ) ) {
      let missing_timeout_msg = log.debug({ code: `ALK0296`, context: `internal nav_handlers`, level: `error` },
        `ALKiln's internal list of post-navigation handlers must include "scope.throw_on_non_navigation_timeout()"`
      );
      missing_handler_errors.push( missing_timeout_msg );
    }

    if ( missing_handler_errors.length > 0 ) {
      throw ReferenceError( missing_handler_errors.join(`\n`) );
    }

    return true;
  },

  validation_err_selector: `#daflash .alert-danger`,
  // Discuss: `validation code` message can be on a page even after user fixed
  //   values. Always dismiss `validation code` before trying to continue? Or
  //   just detect navigation through requests and responses, which we need to
  //   switch to anyway.
  // ⚠️ 'display:' and 'none' MUST be separated by a space
  invalid_field_selector: `xpath/.//*[contains(@class, "da-has-error")][not(contains(@style,"display: none"))]`,
  // ⚠️ Assumptions: ": Error" stays in the metadata of the page and #damain
  //   only appears on da error pages
  sys_err_selector: `xpath/.//meta[contains(@content, ": Error")]|.//*[@id="damain"]//h1[contains(text(), "Error")]`,
  // `al_custom_error_action` in base64. Replaces system error pages, but acts
  //   like a question screen. Shows "The error details are no longer
  //   available..." message when GET requests error (default da message?)
  al_err_selector: `.question-custom-error-action .daattributions #trigger[data-variable="YWxfY3VzdG9tX2Vycm9yX2FjdGlvbg"]`,
  checkForErrors: async function ( scope ) {
    /**
     * Return any elements from invalid user answers or system errors & other
     *   data. Avoid throwing. Invalid answers may be the author's goal.
     * 
     * Note: May later want the actual text of the invalid answer messages.
     * 
     * @param {Object} scope - Tests state object
     * 
     * @returns {Object} obj - Named return values
     * @returns {bool} obj.was_found - True if the check found any errors
     * @returns {bool} obj.ok - False if the check found any errors. Discuss:
     *   Should we only use `ok` for internal errors?
     * @param {user|system} obj.type - "user" with invalid answers, "system"
     *   with da or AL server errors
     * @param {[ElementHandle]} obj.error_handles - List of puppeteer element
     *   handles the check found. There can be multiple invalid answer elems.
     * */
    // ⚠️ Keep these error objs in this order. For now, the first item on the
    //   list is the one we later use, and `system` errors have priority.
    let possible_error_types = [
      { type: `system`, handles: await scope.page.$$( scope.sys_err_selector ) },
      { type: `system`, handles: await scope.page.$$( scope.al_err_selector ) },
      { type: `user`, handles: await scope.page.$$( scope.validation_err_selector ) },
      { type: `user`, handles: await scope.page.$$( scope.invalid_field_selector ) },
    ];

    // Can have multiple user errors which we may get the text of in future
    let error_handles = [];
    let was_found = false;
    let type = null;
    for ( let one_err_type of possible_error_types ) {
      if ( one_err_type.handles?.[0] ) {
        // If there's a page visible (locally), give us almost as much time to
        //   examine it as timeout allows. Because of previous actions, this may
        //   still be a bit too long.        
        // Also, if you're debugging and you close the window early, the process
        //   will still take this long to exit after the tests finish. May fix
        //   in future, but it's just during debugging, so yolo for now!
        if ( session_vars.get_debug() ) {
          await time.waitForTimeout( ( scope.timeout - (1 * 1000)) );
        }

        was_found = true;
        error_handles = error_handles.concat( one_err_type.handles )
        if ( !type || one_err_type.type == `system` ) {
          type = one_err_type.type
        }
      }  // ends if first handler
    }  // ends for each error type

    return { was_found, ok: !was_found, type, error_handles };
  },  // Ends scope.checkForErrors()

  throw_on_system_error: async function ( scope, {
    error_data=null, id=`Unknown ID`
  }) {
    /**
     * Throw if there is a system/server error. Include some page text.
     * 
     * @param {Object} scope - Tests state object
     * */
    if ( error_data?.type === `system` ) {
      let alk_msg = [`The test ran into a system error before or on the page with the id "${ id }". The picture of this page, if available, may show more.`];
      let report_msg = reports.addToReport(scope, {
        type: `error`, code: `ALK0147`,
        value: [ alk_msg, ``, await scope.get_system_err( scope ) ].join(`\n`),
      });
      throw Error( report_msg );
    }

    return scope;
  },  // Ends scope.throw_on_system_error()

  get_system_err: async function ( scope, { num_lines=8 }={}) {
    /**
     * Returns a sample of error-related text on a docassemble or Assembly Line
     *   system error page
     * 
     * Note: YWxfZm9ybWF0dGVkX2Vycm9yX21lc3NhZ2U is "al_formatted_error_message"
     * 
     * @param {Object} scope - Tests state object
     * @param {Object} obj - Named arguments
     * @param {int} obj.num_lines - Number of lines of HTML text to return
     * 
     * @returns {str} - A sample of the HTML related to the system error
     * */
    let truncated_text = `Unable to get the text on this page. Check the picture of this page if possible.`
    try {
      
      let page_err_text = await scope.page.evaluate(() => {
        return (
            ( document.querySelector(`#YWxfZm9ybWF0dGVkX2Vycm9yX21lc3NhZ2U`)
            || document.querySelector(`.dabody`)
          ).textContent
        );
      });

      log.debug({ code: `ALK0287`, context: `page_error`, level: `info` },
        `Full text of page error:`, page_err_text
      );

      truncated_text = page_err_text.split(`\n`)
        .slice( 0, num_lines )
        .join(`\n`)
        .trim()
        + `\n...`;

    } catch ( pupp_err ) {
      log.debug({ code: `ALK0292`, context: `internal`, level: `note` },
        `Skipped getting system error screen text with puppeteerjs:`, pupp_err,
      );
    }

    return truncated_text;
  },  // Ends scope.get_system_err()

  throw_on_invalid_answers: async function ( scope, {
    error_data={}, id=`Unknown ID`
  }={}) {
    /**
     * Throw an error if the user has given invalid answers. If the author
     *   simply wants to detect invalid answers and avoid throwing, use
     *   `scope.checkForErrors()`.
     * 
     * Discuss: Change our architecture to handle throwing and reporting in some
     *   central location down/up-stream. Here, for example, I want to add an
     *   error to the report, but "I can't continue" is catching this error and
     *   letting the test pass. How can we handle that? Allow editing the report
     *   after the fact? Throwing the report message with log code and all and
     *   count on the caller to report it?
     * 
     * @param {Object} scope - Tests state object
     * @param {Object} [obj] - Named arguments
     * @param {Object} [obj.error_data] - Maybe data for invalid answers' markers
     * @param {str} [obj.id] - ID of the page that generated errors, if they exist
     * 
     * @returns {Object} - Error data given
     * */
    if ( !error_data.ok && error_data.type === `user` ) {
      let err_msg = `The user got an invalid answer on the page with the id "${ id }". You can check the picture of this page unless you used secrets.`;
      let report_msg = reports.addToReport(scope, { type: `error`, code: `ALK0148`, value: err_msg });
      throw Error( report_msg );
    }

    return error_data;
  },  // Ends scope.throw_on_invalid_answers()

  warn_on_invalid_answers: async function ( scope, {
    error_data={}, id=`Unknown ID`
  }={}) {
    /**
     * Add a warning to the report if the page has invalid answer indicators.
     * 
     * @param {Object} scope - Tests state object
     * @param {Object} [obj] - Named arguments
     * @param {Object} [obj.error_data] - Maybe data for invalid answers' markers
     * @param {str} [obj.id] - ID of the page that generated errors, if they exist
     * 
     * @returns {Object} - Error data given
     * */
    let initial_id = id;
    if ( !error_data.ok && error_data.type === `user` ) {
      // TOOD: Add a deprecation message to Steps that call this
      let report_msg = reports.addToReport(scope, {
        type: `warning`, code: `ALK0290`, value: `The user got an invalid answer on the page with the id "${ initial_id }".`
      });
    }

    return error_data;
  },  // Ends scope.warn_on_invalid_answers()

  throw_on_non_navigation_timeout: async function ( scope, {
    timed_out=false, id=`Unknown ID`
  }={}) {
    /**
     * Throw an error if the page hasn't navigated and the nav check timed out.
     * 
     * @param {Object} scope - Tests state object
     * @param {Object} [obj] - Named arguments
     * @param {Object} [obj.timed_out] - Whether navigation timed out
     * @param {str} [obj.id] - ID of the page that generated errors, if they exist
     * 
     * @returns {undefined}
     * */
    let initial_id = id;
    let timeout_err_message = `The test tried to navigate away from the page with the id "${ initial_id }", but it took longer than ${ (scope.timeout/1000)/60 } min. Unless you used a secret, you can check the picture of this page.`
    if ( !scope.navigated && timed_out ) {
      reports.addToReport(scope, { type: `error`, code: `ALK0146`, value: timeout_err_message });
      throw Error( timeout_err_message );
    }
  },

  throw_on_non_navigation_catchall: async function ( scope, { id=`Unknown ID` }={}) {
    /**
     * Throw an error if the page hasn't navigated. Used in cases where we
     *   haven't identified why the interaction didn't navigate.
     * 
     * @param {Object} scope - Tests state object
     * @param {Object} [obj] - Named arguments
     * @param {str} [obj.id] - ID of the page that generated errors, if they exist
     * 
     * @returns {undefined}
     * */
    let initial_id = id;
    if ( !scope.navigated ) {
      let non_nav_msg = `Was unable to navigate away from page with the id "${ initial_id }".`
      reports.addToReport(scope, { type: `error`, code: `ALK0291`, value: non_nav_msg });
      throw Error( non_nav_msg );
    }
  },

  warn_on_non_navigation_catchall: async function ( scope, { id=`Unknown ID` }={}) {
    /**
     * Warn if the page hasn't navigated. Used in cases where we haven't
     *   identified why the interaction didn't navigate.
     * 
     * @param {Object} scope - Tests state object
     * @param {Object} [obj] - Named arguments
     * @param {str} [obj.id] - ID of the page that generated errors, if they exist
     * 
     * @returns {undefined}
     * */
    let initial_id = id;
    if ( !scope.navigated ) {
      let non_nav_msg = `Was unable to navigate away from page with the id "${ initial_id }".`
      reports.addToReport(scope, { type: `warning`, code: `ALK0293`, value: non_nav_msg });
    }
  },

  take_a_screenshot: async ( scope,{ path }) => {
    /* Takes a jpeg screenshot. Avoids destroying signatures. */

    let fullPage = true;
    // Use only $ as opposed to $$ - just checking for presence of any element
    let signature_elem = await scope.page.$(scope.signature_cont_btn_selector_da_v_1_9_n_and_earlier, { visible: true })
      || await scope.page.$(scope.signature_cont_btn_selector_backup_da_v_1_9_n_and_earlier, { visible: true })
      || await scope.page.$(scope.signature_cont_btn_selector_da_v_1_10_n_and_later, { visible: true });
    if ( signature_elem !== null ) {
      fullPage = false;
    }

    await scope.page.screenshot({
      path: path,
      type: 'jpeg',
      fullPage: fullPage,
    });

    let html_path = path;
    if (path.endsWith(".jpg")) {
      html_path = html_path.substring(0, html_path.length - 4) + ".html";
    } else {
      html_path = html_path + ".html";
    }

    // Also save the HTML of the page
    await scope.page.content().then(content => {
      let server_url = session_vars.get_da_server_url();
      content = content.replaceAll(/"(\/static\/.*\.css\?v=[^"]+")/g, server_url + "$1");
      content = content.replaceAll(/"(\/static\/.*\.js\?v=[^"]+")/g, server_url + "$1");
      content = content.replaceAll(/"(\/packagestatic\/.*\.css\?v=[^"]+")/g, server_url + "$1");
      content = content.replaceAll(/"(\/packagestatic\/.*\.js\?v=[^"]+")/g, server_url + "$1");
      fs.writeFileSync(html_path, content)
    });
  },  // Ends scope.take_a_screenshot()


  //#####################################
  //#####################################
  // Custom timeouts for **a bunch of stuff** for v7+ of cucumber
  //#####################################
  //#####################################
  steps: {

    screenshot: async ( scope, name ) => {
      /* Download and save a screenshot. `name` does not have to be
      * unique as the filename will be made unique. */

      let timestamp = Date.now();
      let { id } = await scope.examinePageID( scope, 'none to match' );
      let short_id = `${ id }`.substring(0, 20);
      // Include the custom name if it has one
      if ( name && name.length > 0 ) {
        let short_name = `${ name }`.substring(0, 70);
        pic_name = `pic-${ short_name }-on-${ short_id }-${ timestamp }`;
      } else {
        pic_name = `pic_on-${ short_id }-${ timestamp }`;
      }

      await scope.take_a_screenshot( scope, { path: `${ scope.paths.scenario }/${ pic_name }.jpg` });

      await scope.afterStep( scope );
    },  // Ends scope.steps.screenshot()

    add_json_vars_to_report: async ( scope ) => {
      /** Uses  https://docassemble.org/docs/functions.html#js_get_interview_variables
      *    to get the variable values on the page of the interview and add
      *    them to the report. */
      let data = await scope.page.evaluate(async function ( elem ) {
        return await get_interview_variables();
      });

      // In future, may be saved to artifact file
      reports.addToReport( scope, {
        type: `json info`,
        code: `ALK0149`,
        value: JSON.stringify( data, null, 2 )
      });
    },  // Ends scope.steps.add_json_vars_to_report()

    link_works: async ( scope, linkText ) => {
      let [link] = await scope.page.$$(`xpath/.//a[contains(text(), "${ linkText }")]`);
      let prop_obj = await link.getProperty( 'href' );
      let actual_url = await prop_obj.jsonValue();

      let linkPage = await scope.browser.newPage();
      // This should not check for a server reload timeout error - it could be going anywhere.
      let response = await linkPage.goto( actual_url, { waitUntil: 'domcontentloaded' });

      let msg = `The "${ linkText }" link is broken.`;
      if ( !response.ok() ) { reports.addToReport( scope, { type: `error`, code: `ALK0150`, value: msg }); }
      expect( response.ok(), msg ).to.be.true;

      // This may cause problems if the linked page is the interview page
      linkPage.close()

      await scope.afterStep(scope);
    },  // Ends scope.steps.link_works()

    set_regular_var: async ( scope, var_name, answer ) => {
      /** Set a non-story table variable (with or without a choice associated with it) to a value. Set:
      *  - Buttons associated with variables
      *  - Dropdowns
      *  - Checkboxes (multiple choice checkboxes must be set to "true" or "false")
      *  - Radio buttons
      *  - Text inputs
      *  - Textareas
      */
      // Let kiln know not to test against trigger variable values, even for proxy vars
      let var_data = await scope.normalizeTable( scope, {
        var_data: [{ var: var_name, value: answer, trigger: scope.trigger_not_needed_flag }],
      });
      // Don't continue if the variable doesn't cause navigation itself. Also,
      // if this variable cannot be set on this page, trigger an error
      await scope.setFields( scope, { var_data, ensure_navigation: false, ensure_all_vars_used: true });
    },  // Ends scope.steps.set_regular_var()

    set_secret_var: async ( scope, var_name, answer_env_name ) => {
      /** Sets a non-story table variable to a "secret" value (i.e. an env var) */
      // Prevent pictures of a screen with a secret.
      scope.disable_error_screenshot = true;

      let var_data = await scope.normalizeTable( scope, {
              var_data: [{
                var: var_name,
                value: answer_env_name,
                trigger: scope.trigger_not_needed_flag,
                flags: {secret_name: answer_env_name}
              }],
      });
      // Don't continue if the variable doesn't cause navigation itself. Also,
      // if this variable cannot be set on this page, trigger an error
      await scope.setFields( scope, { var_data, ensure_navigation: false, ensure_all_vars_used: true });
    },  // Ends scope.steps.set_secret_var

    tap_term: async ( scope, phrase ) => {
      /** Tap a link that doesn't navigate. Depends on the language of the text.
       *  TODO: This may be broken at this point.
       * */
      const [link] = await scope.page.$$(`xpath/.//a[contains(text(), "${phrase}")]`);

      let msg = `The term "${ phrase }" seems to be missing.`;
      if ( !link ) { reports.addToReport(scope, { type: `error`, code: `ALK0151`, value: msg }); }
      expect( link, msg ).to.exist;
      await scope.tapElementAndStayOnPage(scope, { elem: link });
      await time.waitForTimeout(10000);
    },  // Ends scope.steps.tap_term()

    sign: async ( scope, name ) => {
      /** Sign on a signature page. */
      await scope.draw_signature( scope, name );
      await scope.afterStep(scope);
    },  // Ends scope.steps.sign()

    download: async ( scope, full_or_partial_file_href ) => {
      /* Taps the link that leads to the given filename to trigger downloading.
      *    and waits till the file has been downloaded before allowing the tests to continue.
      *    WARNING: Cannot download the same file twice in a single scenario.
      *    WARNING: Must not have any characters that are totally unique to that
      *    page load. It's usually just the name of the file.
      * 
      * TODO: Properly wait for download to complete. See notes in
      * scope.js scope.detectDownloadComplete()
      */
      let [elem] = await scope.page.$$(`xpath/.//a[contains(@href, "${ full_or_partial_file_href }")]`);

      let msg = `"${ full_or_partial_file_href }" seems to be missing on the page. Cannot find a link to that document.`;
      if ( !elem ) { reports.addToReport(scope, { type: `error`, code: `ALK0152`, value: msg }); }
      expect( elem, msg ).to.exist;

      let failed_to_download = false;
      let err_msg = "";
      try {

        const { disposition,  binaryStr } = await scope.page.evaluate(async function ( el ) {
          const url = el.getAttribute("href");
          return new Promise(async (resolve, reject) => {
            const response = await fetch(url, {method: "GET"});
            const reader = new FileReader();
            reader.readAsBinaryString(await response.blob());
            // https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Content-Disposition
            reader.onload = () => resolve({
              disposition: response.headers.get(`Content-Disposition`),
              binaryStr: reader.result
            });
            reader.onerror = () => reject(`🤕 ALK0153 ERROR: Error occurred on page when downloading ${ url }: ${ reader.error }`);
          });
        }, elem);

        err_msg = `could not get the actual name of the file from the response headers.`;
        let actual_filename = await scope.steps.get_response_filename({
          disposition, default_name: full_or_partial_file_href
        });

        if (binaryStr !== '') {
          err_msg = `binary data for download was empty`;
          const fileData = Buffer.from(binaryStr, 'binary');
          fs.writeFileSync(`${ scope.paths.scenario }/${ actual_filename }`, fileData);
          reports.addToReport(scope, { type: `row info`, code: `ALK0154`, value: `Downloaded "${ actual_filename }" (${ fileData.length } bytes) to ${ scope.paths.scenario }`});
        } else {
          failed_to_download = true;
        }

      } catch (error) {
        failed_to_download = true;
        err_msg = error;
      }

      if (failed_to_download) {
        reports.addToReport(scope, { type: `warning`, code: `ALK0155`, value: `Could not download a file matching the name "${ full_or_partial_file_href }" using fetch (${ err_msg }). ALKiln will now fallback to the click download method.` });
        scope.toDownload = full_or_partial_file_href;
        // Should this be using `scope.tapElement`?
        await elem.evaluate( elem => { return elem.click(); });
        await scope.detectDownloadComplete( scope );
      }
    },  // Ends scope.steps.download()

    get_response_filename: async function({ disposition, default_name=`found_no_file_name.pdf` }) {
      /** Given a fetch response headers' Content-Disposition str, return the
       *  filename of the response's file.
       *
       * @returns { string | null } - Name of fetched file
       * */
      let filename = default_name;
      if ( disposition ) {
        filename = disposition.split(`;`)[1].split(`=`)[1];
      }

      // Handle potential UTF-8 encoded filenames
      if ( filename.toLowerCase().startsWith( `utf-8''` )) {
        filename = decodeURIComponent( filename.replace( /utf-8''/i, `` ));
      } else {
        // Replace starting and ending quotes if they exist
        filename = filename.replace( /^['"]/, `` ).replace( /['"]$/, `` );
      }

      // TODO: Add debug log here
      // TODO: Add to the report if we had to use the default name

      return filename;
    },  // Ends scope.steps.get_response_filename()

    compare_pdfs: async function (scope, {existing_pdf_path, new_pdf_path}) {
      let existing_paths = await scope.find_files(scope, {to_find_names: [existing_pdf_path]});
      if (existing_paths.length == 0) {
        // The row wasn't used
        let msg = `Could not find the existing PDF at ${ existing_pdf_path }`;
        reports.addToReport(scope, { type: `error`, code: `ALK0156`, value: msg });
        scope.failed_pdf_compares.push(msg);
        // Return early since we couldn't find the PDF
        return;
      }
      let full_existing_path = existing_paths[0];
      let full_new_pdf_path = `${scope.paths.scenario}/${new_pdf_path}`;
      let diffs = await pdf_reader.compare_pdfs(full_existing_path, full_new_pdf_path);
      if (diffs) {
        let added_str = diffs.filter(part => part.added).reduce((err_str, part) => {
          return err_str + `- ${ part.value }\n`
        }, 'The new PDF added: \n');
        let removed_str = diffs.filter(part => part.removed).reduce((err_str, part) => {
          return err_str + `- ${ part.value }\n`
        }, 'The new PDF removed: \n');
        let msg = `The PDFs were different.\nAdded:\n${ added_str }\nRemoved:\n${removed_str}\n\nThere might be more information if you actually look at the files. You can see the full PDFs at ${ full_existing_path } and ${ full_new_pdf_path}`;
        reports.addToReport(scope, { type: `error`, code: `ALK0157`, value: msg });
        scope.failed_pdf_compares.push(msg);
      }
    },

    set_al_name: async ( scope, var_base, name_str ) => {
      /** Given a variable name and a space-separated string, fills the
      *    appropriate fields on an Assembly Line name question.
      *    It handles any of:
      *    1. A one-word value to set name.text (ex: 'LandlordEtAl')
      *    1. An Individual's name that it will set based on the number of words:
      *       1. Two words - a first and last name (ex: "Tal Taylor")
      *       1. Three words - a first, middle, and last name (ex: "Tal Tay Taylor")
      *       1. Four words - a first, middle, last, and suffix (ex: "Tal Tay Taylor III")
      *
      * The string 'the var'/'the variable' part of the step is optional, as you can see below.
      * This is a linear step, so no trigger var is needed.
      */
      let name_patterns = [
        [ `text` ],
        [ `first`, `last` ],
        [ `first`, `middle`, `last` ],
        [ `first`, `middle`, `last`, `suffix` ],
      ];

      let name_parts = name_str.split(' ');

      if (name_parts.length > 4) {
        let name_parts_last = name_parts[name_parts.length - 1];
        let name_parts_slice = name_parts.slice(0, 3);
        name_parts_slice.push(name_parts_last);
        name_parts = name_parts_slice;
      
        reports.addToReport(scope, {
          type: `warning`,
          code: `ALK0158`,
          value: `The name "${name_str}" has more than 4 parts, but 4 is the maximum allowed. The test will set the name to "${name_parts.join(" ")}".`
        });
      }

      let desired_pattern = name_patterns[( name_parts.length - 1 )];

      let raw_data = [];
      for ( let parti = 0; parti < name_parts.length; parti++ ) {
        let var_name = `${ var_base }.name.${ desired_pattern[ parti ] }`
        let value = name_parts[ parti ];
        raw_data.push({ var: var_name, value: value, trigger: scope.trigger_not_needed_flag });
      }

      let var_data = await scope.normalizeTable( scope, { var_data: raw_data, });
      // Avoid continuing automatically. If this var cannot be set on this page, error
      await scope.setFields( scope, { var_data, ensure_navigation: false, ensure_all_vars_used: true });

      // Continue to next page...?
      await scope.afterStep(scope, {waitForShowIf: true});
    },  // Ends scope.steps.set_al_name()

    set_al_address: async ( scope, var_base, address_str ) => {
      /** Given a variable name and a four-part address formatted as below,
      *    sets the appropriate Assembly Line address fields.
      *
      * The string 'the var'/'the variable' part of the step is optional,
      *    as you can see below.
      * This is a linear step only, so it doesn't need to have a trigger var.
      */
      
      // Get all the parts of the address properly separated
      // First, split apart each line of the address to [address line 1, address line 2, city, state zip]...
      let split = address_str.split(/,\s*/);
      // ...then, separate the state and the zip code...
      let last_parts = (split.pop()).split(/\s+/);
      // ...and add them back in, to end up with [address line 1, address line 2, city, state, zip].
      let address_parts = split.concat( last_parts );
      let start = `${ var_base }.address.`;

      let no_trigger = scope.trigger_not_needed_flag;  // just making the lines shorter
      let raw_data = [
        { var: `${start}address`, value: address_parts[0], trigger: no_trigger },
        // Remove accidental 'Unit' or 'unit ' text in case dev included it accidentally
        { var: `${start}unit`, value: (address_parts[1].toLowerCase()).replace(/unit\s*/, ''), trigger: no_trigger },
        { var: `${start}city`, value: address_parts[2], trigger: no_trigger },
        { var: `${start}state`, value: address_parts[3], trigger: no_trigger },
        { var: `${start}zip`, value: address_parts[4], trigger: no_trigger },
      ];
      let var_data =  await scope.normalizeTable( scope, { var_data: raw_data, });
      // Avoid continuing automatically. If this var cannot be set on this page, error
      await scope.setFields( scope, { var_data, ensure_navigation: false, ensure_all_vars_used: true });

      await scope.afterStep(scope, {waitForShowIf: true});
    },  // Ends scope.steps.set_al_address()

    sign_in: async function ( scope, {
      email_secret_name, password_secret_name, api_key_secret_name
    }) {
      /** Allow the developer to log a user into their server using GitHub
      * secrets to authenticate.
      */
      // Don't take a picture of a failed login in case one of the inputs is correct
      scope.disable_error_screenshot = true;

      // If there is no browser open, start a new one
      if (!scope.browser) {
        scope.browser = await scope.driver.launch({
          headless: !session_vars.DEBUG,
          args: [`--disable-features=HttpsFirstBalancedModeAutoEnable`],
        });
      }
      if ( !scope.page ) { scope.page = await scope.browser.newPage(); }

      // Go to the sign in page
      // TODO: If the user came from an interview, return to the interview.
      let login_url = `${ session_vars.get_da_server_url() }/user/sign-in`;
      
      // TODO: implement and use scope.handle_possible_timeout()
      try {
        // puppeteer will ensure proper timeout.
        await scope.page.goto( login_url, { waitUntil: `domcontentloaded`, timeout: scope.timeout });
        await scope.page.waitForSelector( `.dabody` );

      } catch ( error ) {

        let err_msg = `Error occurred when ALKiln tried to go to "${ login_url }".`
        if ( error.name === `TimeoutError` ) {
          let non_reload_report_msg = `It took too long to load "${ login_url }"`;
          await scope.handle_page_timeout_error( scope, { non_reload_report_data: {
            code: `ALK0159`,
            message: non_reload_report_msg,
          }, error });
        } else {
          // Throw any non-timeout error
          reports.addToReport( scope, { type: `error`, code: `ALK0160`, value: err_msg });
          throw error;
        }  // ends if error is timeout error

      }  // ends try/catch

      let email = process.env[ email_secret_name ];
      let password = process.env[ password_secret_name ];

      // Give as many useful messages to the user as possible if the env vars
      // aren't defined. Eventually, just provide a link to the docs because
      // this is complex
      let email_msg = `The email address GitHub SECRET "${ email_secret_name }" doesn't exist. Check for a typo and check your workflow file.`
      if ( email === undefined ) {
        reports.addToReport( scope, { type: `error`, code: `ALK0161`, value: email_msg })
      }
      let password_msg = `The password GitHub SECRET "${ password_secret_name }" doesn't exist. Check for a typo and check your workflow file.`
      if ( password === undefined ) {
        reports.addToReport( scope, { type: `error`, code: `ALK0162`, value: password_msg })
      }
      // Save API key to clean up interviews later. Nice to have, not critical
      if ( api_key_secret_name ) {
        let api_key = process.env[ api_key_secret_name ];
        let api_key_msg = `The API key in the variable "${ api_key_secret_name }" is missing. Check for a typo in your test, workflow file, GitHub secret, or server config.`
        if ( api_key === undefined ) {
          reports.addToReport( scope, { type: `warning`, code: `ALK0199`, value: api_key_msg });
        } else if ( api_key === `` ) {
          reports.addToReport( scope, { type: `warning`, code: `ALK0200`,
            value: `ALKiln found the API key in the variable "${ api_key_secret_name }", but it was empty. It had no text in it. Edit the value of the GitHub secret or server config variable called "${ api_key_secret_name }".` });
        } else {
          let access_info = await da_api.get_api_key_access_status({ api_key });
          if ( !access_info.has_auth ) {
          reports.addToReport( scope, { type: `warning`, code: `ALK0201`,
            value: `The server rejected the API key in the variable "${ api_key_secret_name }". Does it exist on this server? Was it deleted somehow? You can always make a new one.` });
          }
          // Even if it doesn't have access, give it a shot anyway.
          // Maybe we got something wrong.
          scope.scenarios.get( scope.scenario_id ).api_keys.push( api_key );
        }
      }

      expect( email, email_msg ).to.not.equal( undefined );
      expect( password, password_msg ).to.not.equal( undefined );

      // Try to enter the information
      await scope.page.type( `#email`, email );
      await scope.page.type( `#password`, password );
      let elem = await scope.page.$( `button[type="submit"]` );
      await scope.guard_against_missing_tap_element(scope, { elem });

      // Submit and see what happens
      let winner = await scope.steps.race_sign_in_navigation( scope, { elem });
      let result = winner[ winner.length - 1 ];

      // Add the result to the report and possibly throw errors
      if ( winner[0] === `success` ) {
        reports.addToReport( scope, {
          type: `row info`, code: `ALK0163`,
          value: `Successfully signed into ${ login_url }`
        });
        await scope.afterStep(scope, {waitForShowIf: false});
      } else if ( winner[0] === `failure` ) {
        let error_msg = reports.addToReport( scope, {
          type: `error`, code: `ALK0209`,
          value: `Failed to sign into ${ login_url }. Make sure you followed the instructions at https://assemblyline.suffolklitlab.org/docs/alkiln/writing/#sign-in.\n${ JSON.stringify( result, null, 2 ) }`
        });
        throw new Error( error_msg );
      } else if ( winner[0] === `error` ) {
        let error_msg = reports.addToReport( scope, {
          type: `error`, code: `ALK0210`,
          value: `Error on sign in page at ${ login_url }. Try this by hand and then run the test again.\n${ JSON.stringify( result, null, 2 ) }`
        });
        throw new Error( error_msg );
      }
    },  // Ends scope.steps.sign_in()

    race_sign_in_navigation: async function ( scope, { elem }) {
      /** Wait for sign in navigation success or failure, or system error. */

      // After everything, clean up incomplete promises
      const controller = new AbortController;

      // Redirect
      let redirect_promise = scope.page.waitForResponse(function ( response ) {
        if ( response.status() === 302 ) {
          return { result: response, errors: [], messages: [] };
        }
      }, { signal: controller.signal })
      .catch(( catch_info ) => {
        let message = [log.debug({ code: `ALK0204`, context: `nav`, },
          `302 sign-in wait catch error:`, catch_info.name, catch_info,
        )];
        return { result: null, errors: [new Error( catch_info )], messages: [message] };
      });

      // Invalid credentials, no navigation, no sign in
      let wrong_sign_in_promise = scope.page.waitForResponse(function ( response ) {
        if ( response.status() >= 200 && response.status() < 300 && response.url().includes(`/sign-in`)) {
          return { result: response, errors: [], messages: [] };
        }
      }, { signal: controller.signal })
      .catch(( catch_info ) => {
        let message = log.debug({ code: `ALK0205`, context: `nav`, },
          `200s sign-in wait catch error:`, catch_info.name, catch_info,
        );
        return { result: null, errors: [new Error( catch_info )], messages: [message] };
      });

      // System error
      let error_promise = scope.page.waitForResponse(function ( response ) {
        if ( response.status() >= 500 && response.status() < 600 ) {
          return { result: response, errors: [], messages: [] };
        }
      }, { signal: controller.signal })
      .catch(( catch_info ) => {
        let message = log.debug({ code: `ALK0206`, context: `nav`, },
          `500s sign-in wait catch error:`, catch_info.name, catch_info,
        );
        return { result: null, errors: [new Error( catch_info )], messages: [message] };
      });

      let click_promise = elem.click();  // MUST complete
      const winner = await Promise.race([
        Promise.all([ `success`, click_promise, redirect_promise ]),
        Promise.all([ `failure`, click_promise, wrong_sign_in_promise ]),
        Promise.all([ `error`, click_promise, error_promise ]),
      ]).catch(function ( error ) {
        let error_msg = reports.addToReport( scope, {
          type: `error`, code: `ALK0207`,
          value: `Unknown error waiting for results during sign in at ${ login_url }.\n${ error.stack }`
        });
        throw new Error( error );
      });

      // Clean up unresolved promises
      controller.abort();

      let result = winner[ winner.length - 1 ];
      log.debug({ code: `ALK0208`, context: `nav` },
        `Sign-in winner:`, winner, JSON.stringify( result, null, 2 )
      );

      return winner;
    },

    set_random_page_vars: async ( scope ) => {
      /**
       * Give random answers to every field.
       * 
       * ⚠️ Keep hidden fields! With some customdatatypes, we set their values.
       * 
       * */

      let html = await scope.page.content();
      // These are the fields on the current page. Their handles should all exist.
      let fields = await scope.getAllFields( scope, { html: html });
      let buttons = [];

      // For every field on the page
      for ( let field of fields ) {
        // fields[n].tag is HTML tag of node, as a string

        // ⚠️ Keep hidden fields! With some customdatatypes, we set their vals.

        // If the field is a button, save it in a list of buttons that we'll
        //   deal with later
        if ( scope.is_button_ish( scope, { field }) ) {
          buttons.push( field );
        } else {
          // Try to give a random answer for that element tag
          await scope.set_random_input_for[ field.tag ]( scope, { field: field });
          log.stdout({}, `\x1b[36m${ '*' }\x1b[0m`);  // assumes var was set if no error occurred
        }

      }  // End for all page fields

      return buttons;

    },  // Ends scope.steps.set_random_page_vars()

  },  // ends scope.steps

  set_random_input_for: {
    /**
     * ‼️ We call these methods with `set_random_input_for[ tag ]`. You will not
     *   find them called explicitly.
     * */
    a: async function (scope, { fields }) {
      // We don't do anything with links for random input tests
    }, 
    buttons: async function (scope, { fields }) {
      // Get a random button
      let back_btn = null;
      fields = fields.filter( async( field ) => {
        if ( field.selector.includes("daquestionbackbutton") ) {
          back_btn = field;
          return false;
        }
        let handle = await scope.page.$( field.selector );
        let bounding_box = await handle?.boundingBox();
        if ( bounding_box?.height === 0 || bounding_box?.width === 0) {
          return false;
        }
        return true;
      });
      let field = null;
      if (back_btn != null && Math.random() > 0.9) {
        // 10% chance of clicking the back button. Back buttons don't undo
        // external network calls or saving things to Redis, so we make sure
        // programs can handle (or least don't crash) when users press back
        field = back_btn;
      } else {
        field = faker.helpers.arrayElement( fields );
      }
      if (field == null) {
        // Just skip it? Shouldn't happen but has before. Dig in more
        log.debug({ code: `ALK0164`, context: `random`, },
          `A random button field choice was null. These were the fields to choose from:`,
          fields
        );
        return;
      }
      let handle = await scope.get_handle_from_field( scope, { field: field });
      // Send it to be tapped
      await scope.funnel_the_answer( scope, { handle, field, answer: `doesn't matter` });
    },
    textarea: async function (scope, { field }) {
      // Get random paragraph of text
      let answer = faker.lorem.paragraph();
      // Get the element's puppeteer handler
      let handle = await scope.get_handle_from_field( scope, { field: field });
      // Type the random text into the textarea
      await scope.funnel_the_answer( scope, { handle, field, answer: answer });
    },
    select: async function (scope, { field }) {
      // Get the values of all the options of the field
      let handle = await scope.get_handle_from_field( scope, { field: field });
      // Get the values of all the choices
      let answer_choices = await handle.evaluate(function ( elem ) {
        let values = Array.from(elem.querySelectorAll(`option`)).map(element=>element.value);
        return values;
      });

      // Remove the "no selection" option from the list ('')
      // TODO: blue sky - for optional fields allow no selection
      if ( answer_choices[0] === `` ) {
        answer_choices.shift();
      }

      // Select randomly between them
      let answer = faker.helpers.arrayElement( answer_choices );

      // Set that value
      await scope.funnel_the_answer( scope, { handle, field, answer: answer });

    },
    canvas: async function (scope, { field }) {
      let handle = await scope.page.waitForSelector(`#dasigcanvas`);
      // We cannot be sure of knowing the name of the signer and so want to
      //   indicate it's random, but we do want something unique
      await scope.funnel_the_answer( scope, { field, handle, answer: `Random ${ faker.person.lastName() }` });
    },
    input: async function (scope, { field }) {
      /** Handles various `type`s of input element fields, except:
      * 
      * Does not handle "file" type
      * Does not handle custom data values yet, like BirthDate, because they have
      *    `type="hidden"` which also matches other special da fields on the
      *    page that we SHOULDN'T interact with.
      * Does not handle range, which is not a `type`, but it is an input element
      */

      // Use the type instead of the tag to get get the answer for
      // an input field
      let type = field.type;
      
      // Custom datatype question: Do all custom datatypes hide their
      // original field? Probably not...
      // TODO: Move custom datatype checking to the caller of this
      // function somehow - in future, not all custom datatypes will
      // be inputs _and_ this won't handle, for example, a `select` field
      // that is part of a custom datatype with a hidden field - this
      // doesn't take care of that situation.

      let handle = await scope.get_handle_from_field( scope, { field: field });

      // If this is a custom datatype
      let custom_datatype = await scope.get_custom_datatype( scope, { handle });
      if ( scope.get_random_input_for[ custom_datatype ] !== undefined ) {
        // And the custom datatype has a hidden field (which will be the original field)
        let hidden_field = await scope.get_custom_datatype_hidden_field( scope, { handle });
        if ( hidden_field !== null ) {
          // only set the value once - just for the original field
          if ( type === `hidden` ) {

            // set the value
            let answer = await scope.get_random_input_for[ custom_datatype ]( scope );
            await scope.funnel_the_answer( scope, { handle, field, answer });

          }
          // Otherwise ignore the non-original field

        // Untested: If no hidden field exists, just try to set the custom
        // datatype field
        } else {
          // set the value
          let answer = await scope.get_random_input_for[ custom_datatype ]( scope );
          await scope.funnel_the_answer( scope, { handle, field, answer });
        }

      // If this is not a custom datatype
      } else {

        // `file` type inputs come next to an input with a type of ''.
        // Maybe others do too.
        if ( type !== `` && type !== `hidden` ) {
          // Field types that we can't yet handle, but plan to in future
          if ( type === `file` ) {
            reports.addToReport( scope, {
              type: `warning`,
              code: `ALK0165`,
              value: `Sorry, ALKiln's random input tests cannot yet handle "${ type }" fields.`
            });
          } else {
            let answer = await scope.get_random_input_for[ type ]( scope );
            await scope.funnel_the_answer( scope, { handle, field, answer });
          }  // ends if field type is one we cover
        }  // ends if field type exists

      }  // ends else after is custom datatype

    },  // ends scope.set_random_input_for.input
  },  // ends scope.set_random_input_for

  get_custom_datatype_hidden_field: async function (scope, { handle }) {
    /** If there's a hidden field in a custom datatype, returns that
    *    DOM node, otherwise returns null. */

    let hidden_field = await handle.evaluate(( elem )=> {
      // If the element is in a form group**, then extract the form group's
      // datatype value.
      // ** For now the only custom datatype we have is in a form group. In
      // future we should look into what happens with a `fieldset` for
      // `choices:`, etc.
      let custom_datatype = null, matches = null;
      let group = elem.closest( `.da-form-group` );
      // Returns an element or null
      let hidden_child = group.querySelector( `[type="hidden"]` );

      return hidden_child;
    });

    return hidden_field;
  },  // Ends scope.get_custom_datatype_hidden_field()

  get_random_input_for: {
    checkbox: async function ( scope ) {
      return `${ Math.random() > .5 }`;
    },
    radio: async function ( scope ) {
      return `${ Math.random() > .5 }`;
    },
    text: async function ( scope ) {
      return faker.word.sample();
    },
    number: async function ( scope ) {
      let answer = faker.helpers.arrayElement( [`1`, `2`, `3`], 1 );
      return answer;
    },
    date: async function ( scope ) {
      let past = faker.date.past(25);
      let future = faker.date.future(1);

      let date = null;
      if ( Math.random() > .5 ) {
        date = past;
      } else {
        date = future;
      }
      // Ensure 2-digit number for month and day
      let month = ("0" + (date.getMonth() + 1)).slice(-2);
      let day = ("0" + (date.getDay() + 1)).slice(-2);
      // Format the string in the way ALKiln can read it
      return `${ month }/${ day }/${ date.getFullYear() }`;
    },
    currency: async function ( scope ) {
      return `${ Math.random() * 100 }`;
    },
    email: async function ( scope ) {
      return faker.internet.email( faker.word.adjective(), `-`, faker.word.noun(), `example.com` );
    },
    password: async function ( scope ) {
      return faker.internet.password();
    },
    hidden: async function ( scope ) {
      return null;
    },
    BirthDate: async function ( scope ) {
      let date = faker.date.birthdate({ max: 70, min: 0, mode: `age` });
      // Ensure 2-digit number for month and day
      let month = ("0" + (date.getMonth() + 1)).slice(-2);
      let day = ("0" + (date.getDay() + 1)).slice(-2);
      // Format the string in the way ALKiln can read it
      let date_str = `${ month }/${ day }/${ date.getFullYear() }`;
      return date_str;
    },
    ThreePartsDate: async function ( scope ) {
      return await scope.get_random_input_for.date( scope );
    },
  },  // ends scope.get_random_input_for()


  //#####################################
  //#####################################
  // Framework Development
  //#####################################
  //#####################################
  reportIncludesAllExpected: async function ( scope, { expected=[] }) {
    /* Tests the behavior of this testing framework.
    * Test whether the expected values are included in the test report.
    * 
    * @param expected {array} Arr of strs that should appear in the report.
    */
    let scenario = scope.report.get( scope.scenario_id );
    let report = reports.getPrintableScenario( scenario );
    let all_are_included = true;
    for ( let one_expectation of expected ) {
      if ( !report.includes( one_expectation )) {
        all_are_included = false;
        expect( report ).to.contain( one_expectation );
      }
    }

    return all_are_included;
  },  // Ends scope.reportIncludesAllExpected()

  reportDoesNotInclude: async function ( scope, { not_expected=[] }) {
    /* Tests the behavior of this testing framework.
    * Test whether the expected values are not included in the test report.
    * 
    * @param not_expected {array} Arr of strs that should not appear in the report.
    */
    let scenario = scope.report.get( scope.scenario_id );
    let report = reports.getPrintableScenario( scenario );
    let none_included = true;
    for ( let one_expectation of not_expected ) {
      if ( report.includes( one_expectation )) {
        none_included = false;
        expect( report ).not.to.contain( one_expectation );
      }
    }

    return none_included;
  },

};
