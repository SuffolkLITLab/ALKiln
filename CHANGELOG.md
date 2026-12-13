# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/) and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

<!-- How to create a new entry:
See the documentation for Keep a Changelog above.
Try to keep them in this order if possible, skipping what you don't need:

Added - for new features.
Changed - for changes in existing functionality.
Deprecated - for soon-to-be removed features.
Removed - for now removed features.
Fixed - for any bug fixes.
Security - in case of vulnerabilities.

Format:

## [Unreleased]
- 

## [1.0.0] - 2021-01-16

### Added
- 

### Changed
- 

### Deprecated
- 

### Removed
- 

### Fixed
- 

### Security
- 

### Internal
- 
-->

## [Unreleased]

### Changed

- A couple prominent logs now contain the version of ALKiln the test runner is currently using and the file in which the artifact is stored. Closes [#970](https://github.com/SuffolkLITLab/ALKiln/issues/970).

### Fixed

- Switches conditionals for ALKILN_TAG_EXPRESSION to the correct order. Manual workflow dispatch inputs, the fields authors get in GitHub when they manually trigger tests, take precedence. That way authors can override their own env vars for one-off tests. The way it was always meant to be. This won't break existing behavior, just gives access to new behavior.
- Fixes action/download-artifact flaky failures as well as we can until a fix comes from that dependency itself. See [#1137](hhttps://github.com/SuffolkLITLab/ALKiln/issues/1137).

### Internal

- Removes the need to `npm publish --tag...` for each new experimental ALKiln version and the need to manually edit workflow files in order to develop new features, fixes, etc. Instead, builds a tarball from the current commit's code in the same way npm builds it. That is, build our package as npm does, but locally, for CI tests. Closes [#1135](https://github.com/SuffolkLITLab/ALKiln/issues/1135).

## [5.17.4] - 2026-12-07

### Changed

- Authors are probably fine. This was a red-herring and not the actual problem. See more recent fixes. ~~**BEWARE! Test authors should avoid using** `uses: actions/download-artifact@v8` **in your ALKiln Sandbox tests workflow files**. You may otherwise get flaky failing workflows in GitHub even when all your ALKiln tests pass. See https://github.com/actions/upload-artifact/issues/835. Downgraded `download-artifact` v8 to v7 to match our `upload-artifact` trying to avoid flaky CI errors.~~
- Updated dependencies
- Updated nodejs version
- Allowed servers hosted on http, not just https
- Tweaked some report messages around sign-in success or failure
- Print a red "F" that some test failures were missing

### Internal

- Add .nvmrc to help manage node versions
- Add "engine" with node to give warnings for incorrect versions of node
- For making Scenario filename unique on retry, replaced timestamp with a short (6 character) unique id. Timestamps have been insufficient recently.
- Add and tweak some internal logs

## [5.17.3] - 2026-12-03

### Fixed

- Preserve the selected state of checkboxes with a default value when docassemble omits `aria-checked` from their labels.

### Internal

- Moved `checkout` actions' to v7

## [5.17.2] - 2026-10-29

### Added

- Step `I continue` which taps the continue button expecting to navigate to a new page in the interview. `I continue` and `I can't continue` should together replace the behaviors of `I tap to continue`.
- Step `I can't continue` which taps the continue button expecting to fail to navigate. It passes when there are invalid answers or when a continue button is missing. It fails on other errors, like system errors (including Assembly Line custom errors) and timeout errors. Those types of errors should always fail across the whole framework. An author could use `I can't continue` to check that the interview correctly indicated one or more invalid answers. This replaces the practice of using `I tap to continue` twice.

### Changed

- Part 2 of detecting custom AL error screen (final part): Though `I tap to continue` allows invalid answers again, it throws on other errors, like system errors (including Assembly Line custom errors) and timeout errors. Those types of errors should always fail across the whole framework. It also throws if the continue button is missing. See [#656](https://github.com/SuffolkLITLab/ALKiln/issues/656).
- Extended error message when the test causes a docassemble system error page (like syntax errors, etc.) It now should contain some of the relevant contents of the page.
- Tweaked other log messages.

### Fixed

- Restored the documented behavior of `I tap to continue`. Specifically, the documentation describes using `I tap to continue` to potentially trigger invalid answers. To do this, these commits re-implement old behavior - `I tap to continue` never fails with invalid answers or missing continue-type buttons. Does add a small change - `I tap to continue` now throws on other errors, like system errors and timeout errors. Those types of errors should always fail across the whole framework. Note: A different behavior was proposed where an author could tap to continue once and be guaranteed no failures and then fail on a second tap to the same page. There are situations in which this would break potentially live tests. For example, an author could test multiple invalid answers in a row for the same field by cycling through `I tap to continue` and `I should see the phrase`. The proposed change would break those tests. The `I tap to continue` Step does now log its deprecation, as well as copious warnings with invalid answers or ambiguous lack of navigation. See [#1125](https://github.com/SuffolkLITLab/ALKiln/issues/1125).
- Ensured new file upload buttons don't warn about duplicates since they have the same selectors.
- Restored wait for file upload completion signals. See [#1125](https://github.com/SuffolkLITLab/ALKiln/issues/1125).

### Internal

- Fixed confusing error message when tests expected to fail actually pass.
- Started refactoring navigation functions to start untangling that rat's nest formed by overlapping motivations.
- Refactored getting different types of page errors (system error pages vs. user errors.)
- Started refactoring out `scope.examinePageID()` which is currently doing too many things.
- Added tests
- Fixed check for previous filenames on file uploads. See [#1125](https://github.com/SuffolkLITLab/ALKiln/issues/1125).
- Removed `shared_names` from global scope. See [#1125](https://github.com/SuffolkLITLab/ALKiln/issues/1125).
- Use latest AL docassemble image to run all tests instead of just one.

## [5.17.1] - 2026-10-13

### Added

- Added the `I can't continue` Step to assert that pressing the continue button fails to continue. That press should allow the author to then check for invalid answers. Using `I can't continue` once should replace the practice of using `I tap to continue` twice.

### Changed

- Updated to work with docassemble v1.10.n while being backwards compatible. See [issue #1117](https://github.com/SuffolkLITLab/ALKiln/issues/1117)
  - Unable to find some continue buttons
    - Single-line fields like `yesno: likes_good_things`
    - Buttons created with `buttons:`
    - Continue buttons on signature pages
  - Unable to sign with a name
  - Unable to upload files
  - Created infinite loop with 'Restart' button
- Changed the internal behavior of the experimental Step `I can't continue` from testing for errors after the previous Step (whatever it happened to be) to attempting to continue. Failure to continue causes success of the Step.

### Internal

- Added a workflow to test using an Assembly Line docker image
- Test using a cron job to catch failures more regularly
- Remove unsupported Step `Then I arrive at the next page` and moved responsibility to Steps that imply they navigate
- Fixed typo in fixture

## [5.17.0] - 2026-09-10

### Changed

- GitHub action release: Restored our GitHub action's default for ALKiln version to the latest version 5 again. Released first on GitHub actions. NPM release will come in time, but npm has no impact on GitHub action releases.

### Fixed

- Fixed GitHub+You action outdated docassemble cli version causing Scenario timeouts.
- Part 1 of detecting custom AL error screen: Story Table now catches `al_custom_error_action` error. Previously, Story Tables that ran into this screen would get stuck on the AL error page infinitely. Next steps: Linear Steps may need additional development. Currently linear Steps succeed even when they run into AL's error page. That bears additional discussion. See [issue #656](https://github.com/SuffolkLITLab/ALKiln/issues/656) and [PR #1116](https://github.com/SuffolkLITLab/ALKiln/pull/1116).

### Internal

- Simplify workflow files by removing `node` env setup (leaving it to the actions)
- Updated both of our actions' dependencies (the checkout, setup-node, setup-python, upload-artifacts, download-artifacts actions). Closes [#1095](https://github.com/suffolkLITLab/aLKiln/issues/1095). Once again, action related.

## [5.16.1] - 2026-06-01

### Fixed

- In action.yml, replaced `npm rebuild` with an explicit search for existing puppeteer chrome executables. There is no fallback if all of those are missing. Addresses [#1088](https://github.com/suffolkLITLab/aLKiln/issues/1088). We hope to address the core issue when we can.
- Restore custom artifacts path argument to allow environments like action.yml to make and reuse their own artifacts path value in environments where it's hard to pass around return values. Closes [#1055](https://github.com/suffolkLITLab/aLKiln/issues/1055).

### Security

- Moved responsibility for security measures to ALKiln internal development by automating internal security measures with `.npmrc`. Closes [#1088](https://github.com/suffolkLITLab/aLKiln/issues/1088).

### Internal

- Avoid testing on our dev server with every push, uses cron job instead.

## [5.16.0] - 2026-05-14

### Added

- Adds a new optional parameter to `action_for_github_server/action.yml`, the full name of the docassemble image. It defaults to `jhpyle/docassemble:latest`, what we previously used, but can also be changed to an earlier version (`jhpyle/docassemble:1.9.8`) or a different fork of docassemble (`ghcr.io/suffolklitlab/docassemble:latest`). Note that old docassemble versions may sometimes get removed.

### Changed

- Changed the default version of docassemblecli to 0.0.25
- Use `cwd` as the base of file paths. Motivated by ALKiP's upcoming need to change the way it handles its own file paths.
- Handle curl failures while waiting for docassemble server startup. Wrapped the curl call with set +e / set -e so GitHub Actions does not exit on curl failures. All non-zero curl exit codes are treated as "not ready yet" and retried - this covers transient errors like exit code 56 (connection dropped) and exit code 7 (connection refused) that may come up during startup. Added a comment explaining the permissive approach. Changed response value from "000" to "missing" for clarity in logs. See [#1044](https://github.com/SuffolkLITLab/ALKiln/issues/1044).

### Fixed

- Print error correctly when missing sources paths
- Changed the default version of docassemblecli to 0.0.25

### Security

- Security: Gave our main action's `npm install` call the arguments ` --ignore-scripts --min-release-age=7` to improve security against malicious `pre-install` and `post-install` scripts. See [#1053](https://github.com/SuffolkLITLab/ALKiln/issues/1053).

## [5.15.4] - 2025-11-29

### Changed

- Published on correct commit/branch

## [5.15.3] - 2025-11-29

Note: published on incorrect commit

### Fixed

- Update bin versions as per npm instructions

## [5.15.2] - 2025-11-29

Note: published on incorrect commit

### Changed

- Updated dependencies

### Fixed

- Fixed race condition between navigating and extracting button text.

## [5.15.1] - 2025-08-05

### Changed

- Updated dependencies. See [#1012](https://github.com/SuffolkLITLab/ALKiln/issues/1012).

### Fixed

- Fix pdfjs version mismatch with docassemble's most recent version of node. See ALKilnInThePlayground https://github.com/SuffolkLITLab/docassemble-ALKilnInThePlayground/issues/42.

## [5.15.0] - 2025-05-22

### Added

- Add the `constrained random answers` Step. You must put the Step in a "constrained random test template" Scenario which goes in a "constrained random test template" file - a `.feature` file that starts with "alkiln_random". The file **MUST have ONLY 1 Scenario per template file** at the moment. The Step is pretty strict. If there are irregularities, it will probably fail, but it will fail quickly. It is flexible about number of tests, though, and will default to 1. Closes [#962](https://github.com/SuffolkLITLab/ALKiln/issues/962).
- Add `ALKILN_MAX_RANDOM_TESTS_PER_SCENARIO` optional environment variable for the above `constrained random answers` Step. Default value is `40` until we hear otherwise.
- Regular tests that have incorrect syntax will fail more quickly now - very near the start. So will invalid "constrained random test template" files. This will be a little slower for GitHub Sandbox tests right now, but still faster than it has been in the past. Closes [#972](https://github.com/SuffolkLITLab/ALKiln/issues/972).

### Changed

- Improve report indentation and tweak styling.
- Clarify some logs, including addressing bite-sized issues like [#981](https://github.com/SuffolkLITLab/ALKiln/issues/981).
- The report now shows the name of every Step that gets run in a test.

### Internal

- Added: `lib/globals.js` file to hold some shared constant values across the framework. It should NOT manage state. We may want to change the name to `constants.js` or `global_contants.js`. Let's see how it serves us.
- Added: executable scripts for more setup steps - managing the artifacts path (at the start of a run) and validating and generating files.
- Changed: `Log` now prioritizes what folder it stores files in in this order:
    1. Use the argument to use an existing folder and save that to runtime_config.json at root.
    2. Use the argument to make a new folder with that name and save that to runtime_config.json at root.
    3. Use the alread-existing folder name value in runtime_config.json at root
    4. Create a new folder and save that to runtime_config.json at root
- Changed: Add `.error()` to `Log` for visual clarity when storing an error to throw later. We need to discuss this behavior and its return value. To make that work Logs can now get the `error` prop without throwing an error.
- Changed: the Story Table step now accepts multiple ids and stops at whatever id it reaches first. I highly recommend that only ALKiln generated tests use this feature. We may avoid documenting it unless authors ask for it.
- Changed: `.gitignore` and `.npmignore` more things
- Fixed: log codes checker obob.
- Fixed: updated `actions/upload-artifact@v3` to `actions/upload-artifact@v4`

## [5.14.0] - 2025-05-15

### Added

- Adds a linear Step to properly set multi-line values for `textarea`s with a doc string (closes [#1003](https://github.com/SuffolkLITLab/ALKiln/issues/1003)). We are unable to fix the current "set variable" linear Step for this. See [this comment on #655](https://github.com/SuffolkLITLab/ALKiln/issues/655#issuecomment-2876491571).

### Internal

- Changes how Log joins logs.
- Allows reports to accept log messages as an argument without duplicating metadata text. Debug logs will still save duplicate messages.

## [5.13.4] - 2025-01-11

### Changed

- Removed an extraneous log

### Fixed

- Final error showed an undefined var instead of a more useful error message

### Internal

- Refactored `log` into a class that works with ALKiln's 4 possible environments
- Refactored `Log` class to handle throwing errors
- Now store debug information in debug log instead of printing it live
- Removed debug flag so debug logs always get stored
- Added decision/design docs

## [5.13.3] - 2025-01-05

### Fixed

- Updates to latest docassemble HTML. See [#960](https://github.com/SuffolkLITLab/ALKiln/issues/960). Changes all appearances of `fieldset` to keep the code consistent.

## [5.13.2] - 2024-11-23

### Fixed

- Fixes download Step unable to use a partial filename match. The Step needed the whole name, including the extension. See [#725](https://github.com/SuffolkLITLab/ALKiln/issues/725).

## [5.13.1] - 2024-10-23

### Changed

- Moves "expected" status error to only be visible to internal test errors. Closes [#933](https://github.com/SuffolkLITLab/ALKiln/issues/933).

### Fixed

- Detects failed sign in. Closes [#918](https://github.com/SuffolkLITLab/ALKiln/issues/918).
- Fixes undefined `errors` var in `After()`
- Closes [#924](https://github.com/SuffolkLITLab/ALKiln/issues/924), remove extra interview url print

### Internal

- Improved checks of log codes - more robust and flexible. See [#920](https://github.com/SuffolkLITLab/ALKiln/issues/920).
- Returns report text from `.addToReport()` so it can be used again for error messages.
- Update puppeteer to v22.15.0. Closes [#930](https://github.com/SuffolkLITLab/ALKiln/issues/930).
- Update npm vulnerabilities except pdfjs-dist. See docs/decisions/pdfjs_version_2024_08_08.md.
- Adds decision docs
- Updated CONTRIBUTING.md
- Added example.env, closes [#374](https://github.com/SuffolkLITLab/ALKiln/issues/374)
- Closes [#805](https://github.com/SuffolkLITLab/ALKiln/issues/805), create verbose-type log
- Closes [#659](https://github.com/SuffolkLITLab/ALKiln/issues/659), abstract adding to debug_log
- Closes [#925](https://github.com/SuffolkLITLab/ALKiln/issues/925), allow a `Log` to throw an error
- Addresses [#461](https://github.com/SuffolkLITLab/ALKiln/issues/461), setup and takedown reports
- Updates pdfjs-dist for node v20 and v22. See [#952](https://github.com/SuffolkLITLab/ALKiln/issues/952).

## [5.13.0] - 2024-07-11

### Added

- Authors can now make sure that ALKiln deletes the interviews it creates for an ALKiln testing account. They can add a new (optional) value, an API key, to [the "sign in" Step](https://assemblyline.suffolklitlab.org/docs/alkiln/writing/#sign-in) and use the ["start interview" Step](https://assemblyline.suffolklitlab.org/docs/alkiln/writing/#start-interview) to go to the interview. The API key must belong to the user who signs in. Example: `Given I sign in with the email "<username env var>", the password "<password env var>", and the API key "<user API key>`. Admins can create an API key for a regular user with https://docassemble.org/docs/api.html#api_user_user_id_api_post. We will add this to the documentation for the "sign in" Step.

### Changed

- Update links in logs to new Suffolk docs pages

### Fixed

- Now ALKiln deletes interviews upon interview completion for [signed in users](https://assemblyline.suffolklitlab.org/docs/alkiln/writing/#sign-in) as long as the user has an API key. Also, the author must have used the ["start interview" Step](https://assemblyline.suffolklitlab.org/docs/alkiln/writing/#start-interview) to get to the interview. Admins can give an API key to a regular user with https://docassemble.org/docs/api.html#api_user_user_id_api_post. See [#831](https://github.com/SuffolkLITLab/ALKiln/issues/831).

### Internal

- Tests deleting interviews upon interview completion for signed in users.
- Switches to mostly using a lowest-access-level user account for actually running interviews.
- Switches to adding our own `users[0]` question because of changes in Assembly Line.
- Adds @temp_error to neutralize tests that are getting undesired errors right now, but which we anticipate being fixed soon. We want to ignore them for a short while. For example, an upstream change temporarily breaking some tests.
- Excludes docassemble/ALKiln files from log code checks.

## [5.12.0] - 2024-06-06

### Added

- New file with just failure results, including cucumber results when possible. It accumulates Scenario info as the tests run. Even if a test run stops early, there will still be some results.
- New output from ALKiln action - `PATH_TO_ARTIFACTS`. The value is `""` or the path to the folder that contains the output of the test run, if the test run actually happened. Sometimes this folder doesn't get created. For example, if there was a typo in one or more `.feature` file. For example, `"alkiln-2024-06-03 at 02h29m44sUTC"`.
- New outputs from the ALKiln action - `PATH_TO_REPORT_FILE`, `PATH_TO_UNEXPECTED_RESULTS_FILE`, and `PATH_TO_DEBUG_LOG_FILE`.  For example, `"alkiln-2024-06-03 at 02h29m44sUTC/report.txt"`. Authors can choose to use these as they wish. For example, they can put the contents of these files in issues they create from their workflow. Closes [#701](https://github.com/SuffolkLITLab/ALKiln/issues/701).
- Added cucumber output to report.txt.
- Added more explanation for the logs that appear when test runs error in a way that prevents debug_log.txt and such files from being created. We will watch for feedback about the error data itself. It may still be too confusing.

### Changed

- report.txt accumulates over time instead of being created all at once at the end. Even if a test run stops early, there will still be some results.

### Fixed

- Tag expression not being parsed correctly. Surrounded `ALKILN_TAG_EXPRESSION` with `"`.

### Internal

- Download ALKiln's artifacts back into the running job.
- Removed our own workflow's pause between triggers.
- Improved our use of ALKIN_TAG_EXPRESSION env var.
- Exclude tests that we are aware fail. We will test those manually.

## [5.11.2] - 2024-05-17

### Added

- Added new debug log/code to reflect difference between a expected status mismatch and a cucumber status mismatch.

### Changed

- Changed text of error to make it more clear.
- Changed logic of error finding to use expected status for users as well as internal tests. That needs discussion.
- Refactored code in that section.
- Wait till the end to throw some errors so the user can get as much info as possible about the failures.

### Internal

- Exclude another file from code checking (cucumber-report.txt)

## [5.11.1] - 2024-04-06

### Fixed
- Typo in run_cucumber.js

## [5.11.0] - 2024-04-05

### Added

- Add logs for "success" and also non-coded logs for logs that are simply cosmetic - adding a new log to space messages out or show separators.

### Changed

- Error messages now contain error codes. See [#730](https://github.com/SuffolkLITLab/ALKiln/issues/730).
- Removed extra warning from sources path checking. We currently check a bunch of paths to be flexible and forgiving, so almost every test has been get this warning and it can mislead users. Users do still get an error message if we found no paths at all.

### Internal

- Added: Added script to validate log codes (error, warning, info, success, debug logs). Check for duplicate codes, with some exceptions for actions. Check for missing codes - removed codes are stored in another file, allowing this test to work properly.
- Added: The above script also reports what the highest log code is (if tests pass), letting the developer see what log code they can add next when they need to add a new log code.
- Added: Added code validation tests to package.json `test` script.
- Change: Added and edited documentation comments to the workflow files
- Change: Avoid running double tests when someone makes a pull request. See [#869](https://github.com/SuffolkLITLab/ALKiln/issues/869).
- Change: Made sure tests for testing failure all had the same failure tags. Same for warnings.
- Change: Added "Fail" to the start of the Scenario descriptions of each test that tests failure.
- Change: Removed "example" code from bottom of ./action.yml page since we have our own file as an example now.
- Change: Switch a11y tests to only run manually since docassemble changes sometimes cause our tests to fail (which isn't actually relevant to our tests). This may be a temporary fix
- Fix: Stopped using ALKiln version "url".
- Fix: Update dependency action versions. See [#844](https://github.com/SuffolkLITLab/ALKiln/issues/844) and [#871](https://github.com/SuffolkLITLab/ALKiln/issues/871).

## [5.10.4] - 2024-03-25

### Fixed

- Fixes text fields did not get cleared before entering new text. Created problems with text fields that had pre-existing answers, like default answers.

## [5.10.3] - 2024-03-23

### Fixed

- Fixes undefined var name when setting long text or ajax combobox value

### Internal

- Removes test for text on error pages. That keeps changing every now and then. It would be nice to test that we're catching some text, which we can't do right now. Maybe we should be broader with where we get the text since authors can also change the DOM. At least there are screenshots when possible.

## [5.10.2] - 2024-02-29

### Fixed

- Fixed dates only being part-way filled.

## [5.10.1] - 2024-02-23

### Changed

- Fixes the issue that typing is too fast for some fields, like Ajax comboboxes. See [#857](https://github.com/SuffolkLITLab/ALKiln/issues/857).

## [5.10.0] - 2024-02-22

### Added

- New Step: 'I go to ""' to go to any arbitrary url, not just arbitrary interview urls.
- New navigation report messages.
- Allow non-local environments to get debug logs. For example, the GitHub console during a workflow run.

### Changed

- Avoid waiting for "success" on sign in. Not everyone has it.
- Detect signature page variable names with the trigger variable name as a fallback to the `_save_as` input. If a server's config has its `restrict input variables` value set to `True`, the #trigger value is the only way for ALKiln to know which variable the signature is setting. Add an error to the report if ALKiln is unable to find either of those.

### Internal

- Handle non-existence of `elem` more robustly when checking for `elem.disabled`
- Add a pause between pull request tests and push tests when the PR is coming from our own repo
- Make getting page field values more robust by doing more to ensure that undefined option `value`s don't cause errors. For example, ajax combobox `select` options don't always have `value`s

## [5.9.0] - 2024-02-11

### Added

- New feature: 2-column Story Tables that work without the trigger variable. Now column 1, "var", should only contain the actual variable name with no proxies (x, i, j, etc). For example, instead of `x[i].name.first` the var column should now contain `users[0].name.first`. Column 2 is the same as it was before - the answer for the field. See [#582](https://github.com/SuffolkLITLab/ALKiln/issues/582).
- Added console logs enhancing the "progress dots". You don't usually see those till after the tests run. Now more of them should show up during the test run and the name of the Scenario being tested should appear there as well. Unfortunately, the first Scenario behaves differently. We're consulting with the creators of cucumber to understand why that's happening.

### Changed
- Reduced a couple error messages. See [#573](https://github.com/SuffolkLITLab/ALKiln/issues/573) and [#452](https://github.com/SuffolkLITLab/ALKiln/issues/452).

### Internal
- Internal tests: Fixed Scenarios that had failed but had correct reports were instead passing.
- Internal tests: Allow more types of "expected status" for when we test dealing with "undefined", "skipped", etc.
- Internal tests: Changed name suffix values in tests. Assembly Line changed its punctuation a while ago.
- Added doc explaining what internal test results we expect to see as people new to the project are surprised by all our red Fs and yet passing tests.
- Changed our workflow's `on: pull_request_target` to `on: pull_request`. When the former runs tests, `checkout` checks out the target branch's files. It was unhelpful to test the files of the old branch with the new version of ALKiln. The latter checks out the head branch's files. We should be good now.

## [5.8.1] - 2023-12-28

### Fixed
- Restored previous behavior - Projects are now deleted even when a workflow fails. See [#831](https://github.com/SuffolkLITLab/ALKiln/issues/831).
- Fixed typo of comment explaining how to reference the isolated GitHub server action.

### Security
- Harden security for action input handling. That said, the source of the problem would come from author workflows, so there's a lot more authors can do to help this situation than we can. Workflows triggered by pull requests are a specific place to watch. GitHub already has [some default safeguards](https://docs.github.com/en/actions/managing-workflow-runs/approving-workflow-runs-from-public-forks#about-workflow-runs-from-public-forks) to prevent strangers, specifically first-time contributors, from triggering workflows like that. They can also set their [org](https://docs.github.com/en/organizations/managing-organization-settings/disabling-or-limiting-github-actions-for-your-organization#configuring-required-approval-for-workflows-from-public-forks) or [repo](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository#controlling-changes-from-forks-to-workflows-in-public-repositories) to be more strict about pull requests from outside collaborators.

### Internal
- Freeze `docassemblecli` version at 0.0.17. See [#827](https://github.com/SuffolkLITLab/ALKiln/issues/827).

## [5.8.0] - 2023-12-18

### Added
- Step to tap an element without navigating. See [#834](https://github.com/SuffolkLITLab/ALKiln/issues/834).

### Internal
- Use puppeteer `.click()`` again
- Re-activate looking for terms on the page.


## [5.7.0] - 2023-11-14

### Added
- Allow tests to run when a PR is made by switching to docassemblecli's `dainstall` to upload packagese to the Playground. See [#760](https://github.com/SuffolkLITLab/ALKiln/issues/760).

### Internal
- Workflows:
  - Split unit tests into their own file. They have to use `npm install` in our repo and we don't want to use that for Playground tests. It avoids trying to push all the node modules to the Playground which would otherwise cause error 413 "too large".
  - Use our own action in the tests that install on the Playground, to avoid duplicating edits to the action - see [#822](https://github.com/SuffolkLITLab/ALKiln/issues/822).
  - Rename files
  - Also see [#822](https://github.com/SuffolkLITLab/ALKiln/issues/822)

## [5.6.0] - 2023-10-27

### Changed

- For isolated GitHub server, only show GitHub action console logs when `SHOW_DOCKER_LOGS` input is set to `true`. Same for creating the docker logs GitHub artifact. See [#819](https://github.com/SuffolkLITLab/ALKiln/issues/819).

## [5.5.0] - 2023-10-27

### Added
- Added a github action that allows authors to run tests on an isolated server that ALKiln creates on GitHub. They will need to create a new GitHub workflow to run the action. This reduces flakiness that authors' servers can create during server reload caused by updating their config, pulling in a package with a module, and other such things. As with all tests, especially with end to end test, there will always be some flakiness.

### Fixed
- Continuing development of random input test: Deal with non-existent elements, add a default input `type` of 'text', only press 'Back' 10% of the time instead of potentially 50%, navigate back to the interview from an external link (that goes outside the server) if necessary. Also add more debug logs to help diagnose problems. https://github.com/SuffolkLITLab/ALKiln/pull/633

## [5.4.2] - 2023-10-22

### Changed
- Downloads are now faster! You won't have to wait for the full duration of a step (30 seconds by default) to download a file anymore. See [this PR](https://github.com/SuffolkLITLab/ALKiln/pull/798) for more details.

## [5.4.1] - 2023-10-18

### Internal
- BREAKS ALKilnInThePlayground v1.2.0 and below (as we discussed) as that project is still exploratory. Can now take the location of the "sources" folder or folders as an argument in the command line. The formats are `npm run cucumber @tags -- --sources=./foo` and `alkiln-run @tags --sources=./foo`.

## [5.4.0] - 2023-10-14

### Added

- New step to compare PDFs!
    - An example: `I expect the baseline PDF "something-in-sources.pdf" and the new PDF "downloaded.pdf" to be the same`
    - See [#774](https://github.com/SuffolkLITLab/ALKiln/pull/774) for more details.

## [5.3.0] - 2023-10-14

### Added
- Screenshots now come with an HTML file of the same page. Pages can be examined for their full errors and for accessibility details. Note that styles are weird because we don't control the page with js like docassemble does. Otherwise hidden elements are visible, etc. See [#763](https://github.com/SuffolkLITLab/ALKiln/issues/763).

### Fixed
- Fixed and improved error for accessibility failures. See [#744](https://github.com/SuffolkLITLab/ALKiln/issues/744).

### Internal
- Refatored report functions into their own file. See https://github.com/SuffolkLITLab/ALKiln/issues/770.
- Changed the format of the aXe file name to shorten it by avoiding repeating the scenario name.

## [5.2.1] - 2023-09-29

### Added
- New warning message to the developer when their date string doesn't have a `/` in it.

### Changed
- Told the user the url of the interview ALKiln tried to load. See https://github.com/SuffolkLITLab/ALKiln/issues/696.

### Fixed
- Restored Assembly Line custom datatype three-parts dates functionality. See https://github.com/SuffolkLITLab/ALKiln/issues/764.
- Fixed "today" not being converted into a date for custom datatypes.

## [5.2.0] - 2023-09-16

### Changed
- Make `I tap to continue` case insensitive to allow the author to match the capitalization of the button in Docassemble.

## [5.1.0] - 2023-08-12

### Added

- Comboboxes - can now fill in comboboxes on the latest Docassemble.

### Fixed

- Filling out a hidden field right after a date field triggered the date's calendar popup, which I believe ate the input for the next visible field.

## [5.0.2] - 2023-07-20

### Fixed

- Accept `SERVER_RELOAD_TIMEOUT_SECONDS` as an env var input in GitHub.

## [5.0.1] - 2023-07-18

### Changed

- Increment version of ALKiln that action.yml is using.

## [5.0.0] - 2023-07-18

### Added

- added additional functionality to the sign method to allow developers to take a name argument to sign on canvas: issue #596
- A new script: `alkiln-run`, which acts like `npm run cucumber`, but can
  be run in any directory, not just in an npm package.
- Additional environment variables and their validation to allow for tests that run on a developer's server/Playground instead of through GitHub. Also, other functionality for that purpose. [Issue #661](https://github.com/SuffolkLITLab/ALKiln/issues/661)
- Tests for new session_vars behavior and improve previous tests.
- Adds `npm-shrinkwrap.json`, so installs from npm will have fixed version dependencies.
- Allow author to specify loops with only `.target_number`. e.g. to leave out `.there_are_any`. See [issue #706](https://github.com/SuffolkLITLab/ALKiln/issues/706) and Story Table documentation in docs folder.

### Changed

- BREAKING: the github action no longer runs `npm run XYZ`; it directly calls scripts,
    e.g. `alkiln-setup`, `alkiln-run`, `alkiln-takedown`
- BREAKING: Remove EXTRA_LANGUAGES env var as languages are being handled through cucumber `Examples` now.
- upgraded cucumber v8.6.0
- using cucumber's JS API to run tests. For more details on how it works,
    see [the cucumber-js docs](https://github.com/cucumber/cucumber-js/blob/main/docs/javascript_api.md).
- don't print the ["publish this cucumber report" message](https://github.com/cucumber/cucumber-js/blob/main/docs/configuration.md#options)
- Adjusted validation of some environment variables to account for Playground vs. GitHub or local test runs. [Issue #661](https://github.com/SuffolkLITLab/ALKiln/issues/661)
- Docassemble Project name prefix now includes ALKiln in it for clarity
- Change interface for testing languages. See [#713](https://github.com/SuffolkLITLab/ALKiln/issues/713).
- Freeze all npm package versions.

### Fixed

- DOCKER UPDATE (for ALKilnInThePlayground): Allows ALKilnInThePlayground to upload files. See <https://github.com/SuffolkLITLab/docassemble-ALKilnInThePlayground/issues/18>. This may require some developers to update their system (updating their docker image) if they are below [docassemble-os 1.0.8](https://github.com/jhpyle/docassemble-os/releases/tag/v1.0.8). You can tell if you are below docassemble-os 1.0.8 if you run `docker image inspect jhpyle/docassemble | grep Created` on your host server (Lightsail, etc.) and the created date is before 2023-04-09. You can update as described in [the documentation](https://suffolklitlab.org/legal-tech-class/docs/practical-guide-docassemble/maintaining-docassemble#updates-to-the-docassemble-container). Updating to a new docker images is something that all docassemble users will have to do sometime anyway, sometimes for security.
- Conform upload file behavior to that of other Story Table rows - avoid erroring when field isn't set properly unless using all variables is required.
- Projects created in da each have a unique name. <https://github.com/SuffolkLITLab/ALKiln/issues/663>
- Shorten path names to try to accommodate limitations of windows systems while still keeping enough useful information to help devs identify the test outputs. <https://github.com/SuffolkLITLab/ALKiln/issues/618>
- Updated field decoding to handle new object field encoding. See [#711](https://github.com/SuffolkLITLab/ALKiln/issues/711)
- Allow multiple languages to be tested again. See [#713](https://github.com/SuffolkLITLab/ALKiln/issues/713).
- Fill in time fields correctly. See [#726](https://github.com/SuffolkLITLab/ALKiln/pull/726).
- Allow `.target_number` to be 0. See <https://github.com/SuffolkLITLab/ALKiln/issues/706>.
- Use the right number of loops for `.target_number`. See <https://github.com/SuffolkLITLab/ALKiln/issues/706>.

### Security

- Pass docassemble API keys through HTTP headers instead of as parameters.
  - Parameters to certain HTTP requests are printed directly in docassemble's
    uWSGI log, leaking API keys to actors with log access on your docassemble
    server
- Update dependencies. See [#727](https://github.com/SuffolkLITLab/ALKiln/pull/727).

### Internal

- added a test for multiline json values (only ones set by code not by user input)
- added an internal section to the change log

## [4.11.1] - 2023-03-21

### Changed

- Get error data from server errors

## [4.11.0] - 2023-03-13

### Changed

- Shorten Axios errors to make them more readable (<https://github.com/SuffolkLITLab/ALKiln/pull/632>)

## [4.10.4] - 2023-02-15

### Added

- Contribution docs

### Fixed

- #511, couldn't take screenshots of signature pages <https://github.com/SuffolkLITLab/ALKiln/issues/511>

## [4.10.3] - 2023-01-11

### Removed

- Internal - ignore local test output files. Part 2 of the process out of 2.

## [4.10.2] - 2023-01-11

### Removed

- Internal - deleted unignored local files (since adding .npmignore). Part 1 of the process out of 2.

## [4.10.1] - 2023-01-07

### Changed

- Fix artifacts not being saved in GitHub. See <https://github.com/SuffolkLITLab/ALKiln/issues/629>.
- Make internal test folder names a bit simpler and more modular-izable.

## [4.10.0] - 2022-11-17

### Changed

- Don't mark `...there_in_another | False |` in story tables as invalid, as it's necessary for some
  workflows (see <https://github.com/SuffolkLITLab/ALKiln/pull/580> for a longer discussion).
  - Explicitly **not** documented, as we don't want to encourage people to use it if it's not
    necessary for their interviews.
- continuing between screens will no longer press button with the `btn-primary` class. This means
  that it won't press "Exit", or "Restart" buttons, to avoid getting in an infinite loop.
- Shorten test report and artifact filenames, attempting to have fewer files whose whole paths are
  longer than 260 characters. (See <https://github.com/SuffolkLITLab/ALKiln/pull/626> for details).

### Fixed

- Corrects the month in the artifact folder timestamp; was printing things like `81` for September
  instead of `09`, because of a `+` being interpreted as Javascript string concatenation and not math.

## [4.9.3] - 2022-09-07

### Fixed

- `retry` of failed tests not implemented for developers. See <https://github.com/SuffolkLITLab/ALKiln/issues/601>.

## [4.9.2] - 2022-09-02

### Fixed

- Environment variables `SERVER_RELOAD_TIMEOUT_SECONDS` and `MAX_SECONDS_FOR_SERVER_RELOAD` were being used as milliseconds instead of seconds. See <https://github.com/SuffolkLITLab/ALKiln/issues/606>.

## [4.9.1] - 2022-09-01

### Fixed

- runtime_config.json gets created when needed when artifacts folder is created. See <https://github.com/SuffolkLITLab/ALKiln/issues/600>.

## [4.9.0] - 2022-09-01

### Changed

- Allow devs to test an arbitrary interview. See <https://github.com/SuffolkLITLab/ALKiln/issues/600>.
- Create artifacts folder even when setup has been skipped. See <https://github.com/SuffolkLITLab/ALKiln/issues/600>.

## [4.8.0] - 2022-08-30

### Changed

- Date for filenames. Format date in y-m-d format instead of d-m-y that it had by default. Include ms.

## [4.7.2] - 2022-08-09

### Changed

- Inform the developer when a test failure may have been caused by a server reload. See <https://github.com/SuffolkLITLab/ALKiln/issues/392>.
- Retry all failing tests once.

## [4.7.1] - 2022-08-07

### Changed

- Ensure unique folder names for random input screenshots in case developer uses multiple random steps in one Scenario.
- Ensure random input detects unexpected interview errors.

### Fixed

- Fix failure when signature page is the first screen.
- Internal tests failing even when failure status is as expected.
- Double printing in report of scenario failure, one of them even when Scenario was possibly non-failure, like skipped.

## [4.7.0] - 2022-07-27

### Added

- Generate random input to fill out a simple form automatically. Does not yet ensure that random screenshot folder names are unique, or that error screens are detected as errors. 4.7.1 implements those.

### Changed

- Add page id to the "Missing Variable or variables on page" error report
- Allows Story Tables to not include a header row, as long as they have 2 or 3 columns.
  This isn't the suggested way at the moment, since including headers is more readable,
  but can prevent confusing and unnecessary errors.

## [4.6.2] - 2022-06-28

### Changed

- Put cucumber tests' artifacts in one folder. See <https://github.com/SuffolkLITLab/ALKiln/issues/552>.
- Add separate artifacts dir for our own internal tests, like unit tests
- Abstract names of some of those artifact directories

## [4.6.1] - 2022-06-28

### Fixed

- Single dropdown fields on pages are now recognized as fields properly

## [4.6.0] - 2022-06-10

### Added

- Steps to test web accessibility either on individual page or for all subsequent pages.

## [4.5.2] - 2022-06-10

### Fixed

- (internal) Expected in report is reset properly
  - if a test used "the Scenario report should include ...", then all tests that were
    run after that would pass even if the test itself failed but wasn't expected to fail

## [4.5.1] - 2022-06-10

### Fixed

- Corrected some schema errors in the `action.yml` (the `run` key was specified twice, should only have been once, and `required: False` is needed
  for optional inputs)

## [4.5.0] - 2022-05-23

### Added

- Steps that tap tabs (made using the `tabbed_templates_html` function from ALToolbox) and other arbitrary elements on the page.

## [4.4.0] - 2022-05-23

### Added

- Appends the results of the cucumber [summary formatter](https://github.com/cucumber/cucumber-js/blob/main/docs/formatters.md#summary) to the `debug_log.txt`, which includes useful stack traces into the Kiln code when tests fail.

### Fixed

- Prevent login info from being saved in the report or screenshots being taken on error. [#599](https://github.com/SuffolkLITLab/ALKiln/issues/559).
- Prevent error screenshots of screens that used a secret.

## [4.3.0] - 2022-04-07

### Added

- GitHub environment variable `MAX_SECONDS_FOR_SETUP` to set a custom maximum time for setup and takedown for packages that take a long time to load.

## [4.2.0] - 2022-04-05

### Changed

- Pin versions of dependencies in action.yml and package.json
- Change log.txt file to debug_log.txt and upload as github artifact.
- Update cheerio version to remove vulnerabilities.

## [4.1.1] - 2022-04-01

### Added

- Step to set vars to secret variables. That is, using environment variables while hiding the names of those variables in the report, errors, and console logs.

## [4.0.0] - 2022-03-30

### Added

- BREAKING: Add package.json creation/overwriting to action.yml. Simplify package.json.
- BREAKING: Add action.yml that runs most of what users' workflows run now, along with notes for a new user workflow that will take less maintainance. See #420. We need to add documentation on how to write a workflow file as it currently is if they want to take back control. Setup interview has not yet been updated with this workflow.
- Step: `the text in the JSON variable "variable_with_text_value" should be`. Compare JSON variable with a text value to given text. See #470. Does not accept nested values, e.g. "child.name.first". Downloads all the JSON vars to a .json file in the "downloads" artifacts.
- Step to log the page's JSON variables and values in the report. Future goal: save to file. See #454.
- Step to log into the developer's docassemble server account using GitHub SECRETs. See #499.
- Create log.txt for report items and uploaded as github artifact so there's always some kind of output.
- Add control of alkiln npm version to the action.yml

### Changed

- BREAKING: NPM package is now suffolklitlab scoped package. Refer to @suffolklitlab/alkiln from now on.
- BREAKING: Update to v13 of puppeteer
- BREAKING: Update to v7 of cucumber
- BREAKING: Update action.yml node to v17
- BREAKING: Use alkiln v4 package.json we create during the test run in `action.yml` (as discussed in #489)
- BREAKING: Use API key to access da server, create projects, pull code, delete projects, and check for server restart.
- BREAKING: Throw an error for uploading nonexistent file, changed to error instead of warning in reports.
- Update test setup interview to v4 of ALKiln.
- Remove and ignore package-lock.json so that our tests will behave more like our users' tests
- Add warning in steps.js for name input with too many parts. Add test in reports.
- fix typo in the report
- Allow a developer to wait as a first Step. See #387.

<!-- ## [3.0.1-peer-deps.1] - 2021-12-07 -->
### Removed

- Peer dependencies and dev dependencies. Now `cucumber` is just a dependency. See <https://github.com/SuffolkLITLab/ALKiln/issues/396> for discussion. Setup interview has not been updated to remove dependencies.

### Fixed

- Proxy var story table row matches for any page containing the given variable name when there's only one row for the relevant variable. #464.
- Fixed interview name not allowing url parameters. #449
- Freeze colors npm package to before bug in both package.json and action.yml
- Fix invalid project name allowed.
- fix typo in the report.
- session_vars branch path regex not removing start of branch path

## [3.2.1] - 2022-02-09

### Fixed

- Typo in report that was messing up copy/paste of test table

## [3.2.0] - 2022-02-09

### Added

- Add Step to log into server account using GitHub SECRETs (environment variables). See #499.

## [3.1.11] - 2022-02-02

### Changed

- Handle an Assembly Line name Step value that has too many names, including a warning for the developer. Include the first three names and the last name to try to catch suffixes.

## [3.0.11] - 2022-01-25

### Added

- Step: `the text in the JSON variable "variable_with_text_value" should be`. Compare JSON variable with a text value to given text. See #470. Does not accept nested values, e.g. "child.name.first". Downloads all the JSON vars to a .json file in the "downloads" artifacts.

## [3.0.10] - 2022-01-24

### Added

- Step to log the page's JSON variables and values in the report. Future goal: save to file. See #454.

## [3.0.9] - 2022-01-10

### Security

- Install the security fix in the action's package.json as well. Because dependents have to require cucumber itself, if they're not using our action (if they have their own package.json), they're going to have to implement this fix in their repo too. That's why our fix isn't working. We'll start the process of helping developers update. We also need to deprecate all previous versions of ALKiln. See #489.

## [3.0.8] - 2022-01-10

### Security

- Fully publish the security fix in v3.0.7

## [3.0.7] - 2022-01-10

### Security

- Pinned colors library to 1.4.0. See <https://www.bleepingcomputer.com/news/security/dev-corrupts-npm-libs-colors-and-faker-breaking-thousands-of-apps/>. We don't use faker, so we don't need to handle that.

## [3.0.6] - 2022-01-07

### Changed

- See #371
- Scenario heading tags are now on a second line
- Artifact filenames use dashes more and are created separately from Scenario headings
- Scenario ids are separated from filenames and Scenario headings

## [3.0.5] - 2022-01-06

### Added

- Add action.yml that runs most of what users' workflows run now, along with notes for a new user workflow that will take less maintainance. See #420. We need to add documentation on how to write a workflow file as it currently is if they want to take back control. Setup interview has not yet been updated with this workflow.
- Add package.json creation/overwriting to action.yml. Simplify package.json.

<!-- ## [3.0.1-peer-deps.1] - 2021-12-07 -->
### Removed

- Peer dependencies and dev dependencies. Now `cucumber` is just a dependency. See <https://github.com/SuffolkLITLab/ALKiln/issues/396> for discussion. Setup interview has not been updated to remove dependencies.

### Fixed

- Fixed interview name not allowing url parameters. #449

## [3.0.4] - 2021-12-11

### Fixed

- Use different criteria for testing that the package was saved.

## [3.0.3] - 2021-12-11

### Fixed

- Implement a temporary fix for inability to pull private repos into empty da Projects. See <https://github.com/SuffolkLITLab/ALKiln/issues/417#issuecomment-991812294>

## [3.0.2] - 2021-12-10

### Changed

- Improve some error messages and handling for the new private repo workflow.

## [3.0.1] - 2021-12-10

### Fixed

- Allow authenticated GitHub user to pull from a private repository for which they have at least read permissions.

## [3.0.0] - 2021-12-07

### Changed

- v3 release to update to da Bootstrap 5. Breaks for servers that have not yet updated to that da version.

## [2.7.0-pre-update-dom.4] - 2021-12-03

### Changed

- Give test resetting, a common failure point, a couple of tries and add a warning and instructions about simply re-running the tests.

## [2.7.0-pre-update-dom.3] - 2021-12-02

### Fixed

- Abandon puppeteer clicks and handle them all ourselves. This means people can't run a mobile device because they can't tap. It takes some implementation. See <https://stackoverflow.com/a/56547605/14144258>.

## [2.7.0-pre-update-dom.2] - 2021-12-02

### Fixed

- Quick fix for frequent timeout errors. See <https://github.com/SuffolkLITLab/ALKiln/issues/389#issuecomment-984844240>, Option 1 - disable cucumber timeout and, instead, handle timeout errors to allow 3 attempts to load an interview. For future development, convert to API key to check if server is restarting.

## [2.7.0-pre-update-dom] - 2021-11-22

### Changed

- Update to Bootstrap 5 Docassemble DOM changes
- Remove test(s?) for guessing proxy vars as we don't do that anymore #221
- Added instructions for using tags when running cucumber tests
- Handle clicking in `tapElement()` ourselves now instead of with puppeteer. See previous commit for the change.

## [2.6.0] - 2021-08-07

### Added

- 'today' and 'today - 1' for setting dates

## [2.5.4] - 2021-08-07

### Fixed

- In page load, total timeout needs to be checked in more places to give useful error message before Step fully times out.

## [2.5.3] - 2021-08-06

### Fixed

- Not giving enough time for package to load - failing too soon on error of module not found.
- Not waiting for package page to appear on setup: <https://github.com/plocket/docassemble-cucumber/issues/367#issuecomment-892591770>. I believe we tried this in the past and it wasn't enough.

## [2.5.2] - 2021-08-03

### Fixed

- Wrong error when server times out on page load.

## [2.5.1] - 2021-07-31

### Added

- Tests for failed Scenarios and their reports

### Changed

- Tweak report wording

### Fixed

- Internal report check logic
- Loading page did not catch system error and re-trying without timeout was not robust.

## [2.5.0] - 2021-07-31

### Added

- Report line for error on load.
- Internal testing Step to test contents of reports include certain content.
- Internal testing Step to check passing tests should be passing and failing ones should be failing.

## [2.4.2] - 2021-07-31

### Fixed

- Steps that set vars (other than the story table) should fail when they can't set their var, but they did not fail.

## [2.4.1] - 2021-07-24

### Fixed

- Upload Step wasn't waiting for files to finish uploading

## [2.4.0] - 2021-07-23

### Added

- Values can be set to comma-separated list of names of files to upload to upload multiple files. Files must be in the package's 'sources' folder or in the 'tests/features' folder.

### Changed

- Increased `showif_timeout` because a hidden field missed getting set via a race condition. The only explanation we could come up with was that the field wasn't shown fast enough.
- Allow duplicates of '[class="file-caption-name"]' fields as they should not be dangerous.

## [2.3.0] - 2021-07-22

### Changed

- Report: List failed scenarios first, other non-passing scenarios second (should not run into those much I think), and passed scenarios last.
- Two internal tests adjusted to be 10 secs shorter each
- One internal test tag updated

### Fixed

- Some report ids not being recorded because old id from previous test was not different from new id in new scenario.

## [2.2.3] - 2021-07-18

### Changed

- Updated package-lock.json with `npm fix` based on `npm audit`

## [2.2.2] - 2021-07-16

### Fixed

- `toBase64` returns default valid base 64 value with clear name if needed

### Added

- Clarifying code comments

## [2.2.1] - 2021-07-14

### Fixed

- Variable undefined in scope.js (message)

## [2.2.0] - 2021-07-12

### Added

- Tests for reports for unexpected failures

### Changed

- Bump minor version for added timeout behavior, etc.

## [2.1.8] - 2021-07-11

### Added

- Step: Custom global timeout, #317, for when interviews know they'll need longer timeouts for such things as loading large documents.

### Changed

- Timeout is now 30 sec instead of 2 min as individual devs can set a custom timeout for their scenarios. We've made an assumption that this will be enough for most interviews and will have to see if that bears out.

## [2.1.7] - 2021-07-08

### Added

- More detailed reports that print 1. variables that were set on each page 2. all rows that set variables, and 3. all rows that weren't used

## [2.1.6] - 2021-07-07

### Added

- Backwards compatibility with `#sought_variable` element.
- Report tests

### Fixed

- Typo in report

## [2.1.5] - 2021-07-07

### Changed

- Not sure. Can't find this commit.

## [2.1.4] - 2021-07-06

### Fixed

- Var name typos in `scope.ensureSpecialRows()`

## [2.1.3] - 2021-07-06

### Added

- Reports now also show data about which variables were used on each page, as well as a list of which variables from a story table were used and which weren't.

## [2.1.2] - 2021-07-04

### Changed

- Refactor `scope.processVar()`, including rename

## [2.1.1] - 2021-07-04

### Changed

- Use new Buffer reference instead of old deprecated reference.

## [2.1.0] - 2021-07-01

### Added

- Support interview filenames ending in `.yml` in the first step

## [2.0.0] - 2021-06-29

### Added

- Support for `.there_is_another` loops in story tables using `.target_number`
- New step: 'I should see the link to' and its test.
- 'I get to' is available in the `And I get to the question "some id" with this data:` instead of just 'the user gets to'
- Add some warnings/feedback for the developer.
- Tests for some observational Steps.
- Tests for some interactive Steps.
- Tests for Assembly Line package-specific tests.
- Move debug logs for getMatchingRow and getPageData to appropriate places.

### Changed

- Added `trigger` column to table to define trigger var (| var | value | checked | trigger |). See <https://github.com/plocket/docassemble-cucumber/issues/256>. This allows devs to use index vars and generic objects (proxy vars) freely in their interview.
- Tried to make element selectors more picky.
- Make screenshot names unique and line up alphabetically with timestamps.
- Allow more languages in scenario name.
- Different data structure for matches - check one field at a time - and replace `page_data` with `fields`.
- Remove the need for the `checked` story table column and prop by: 1) Moving the `value` of checkboxes into their var name column. 2) Moving the `checked` value of checkboxes into the `value` column.
- Combined checkbox encoding matching regex into one regex.
- Steps setting choices now work the same as the story tables - only two values given. No need for a 'trigger' column value.
- Updated tests to match new functionality.

### Deprecated

- Previous formats of the table: `| var | choice | value |` *and* `| var | value | checked |`

### Removed

- Some Steps that won't work with translations and are not currently being used by anyone. TODO: Look up and ennumerate which steps.
- `checked` column.
- `scope.getField()` and other now unused scope functionality.

### Fixed

- Assert found invalid input.
- 'I sign' was passing incorrect arguments.
- Regex testing for match to proxy var - both the regex itself being more strict and the test for a match being more predictable.
- #202 handles accidental mixup of single quotes for double quotes or visa versa in all columns.

## [1.3.5] - 2021-05-04

### Added

- Handles setting [AssemblyLine](https://github.com/SuffolkLITLab/docassemble-AssemblyLine) ([ALToolbox](https://github.com/SuffolkLITLab/docassemble-ALToolbox)) `BirthDate` datatype. [See example of HTML here](https://github.com/plocket/docassemble-cucumber/pull/217).

## [1.3.4] - 2021-04-21

### Fixed

- Dropdowns created with objects always fail.

## [1.3.3] - 2021-04-16

### Changed

- This repo no longer has an action to generate test folders and scripts in the dependant repo. From now on, devs will use the interview in <https://github.com/plocket/docassemble-ALAutomatedTestingTests> to add it themselves. Note: That interview will put the tests in the `/sources` dir. Previous repos' scripts will continue as they are.

## [1.3.2] - 2021-04-07

### Changed

- Each test run creates a unique da Project now. No need to wait for previous tests to finish.

## [1.3.1] - 2021-04-07

### Fixed

- Message about duplicate selector matches.
- Bump *minor* version number appropriately.

## [1.2.8] - 2021-04-06

### Fixed

- Newly found race condition on 'continue'. Can replicate inside of [DBD](https://github.com/caroRob/docassemble-DeadBrokeDads2/tree/add_tests_to_separating_interview_code_etc) very consistently, but not outside of it. See [#190](https://github.com/plocket/docassemble-cucumber/issues/190).
- Make action buttons more permissive. Some action buttons don't lead to an event, they just have a url. See [#200](https://github.com/plocket/docassemble-cucumber/issues/200).
- Fix all checkboxes getting checked no matter what.
- Account for `choices:` specifier DOM difference - unlike other fields, it has no `.form-group` container.
- Incorrect truthy test.

### Added

- New warning in report about variable appearing on a page in multiple places.

## [1.2.7] - 2021-04-05

### Changed

- A new table format is highly encouraged: `| var | value | checked |`. var = variable name, value = words of the value to set, checked = whether to select or unselect a checkbox (only needed for checkboxes).
- Basically, address much of [#158](https://github.com/plocket/docassemble-cucumber/issues/158), as noted below.

### Deprecated

- Previous version of table columns format (`| var | choice | value |`). The new version uses `| var | value | checked |`, though we do need a better name than `checked`. It will simplify the table for developers and for the code.

### Fixed

- Some proxy field var name finding
- Improved page var name finding in general
- Refactored to get all fields from the page first, then compare to a new format of table

## [1.2.6] - 2021-03-14

### Added

- Automated integrated self-testing
- Unit tests for getField with cheerio
- Refactor getField to use data

### Fixed

- Infinite loop when specific button tap causes error #168
- Some items not getting selected at all (scroll into view problem)

## [1.2.5] - 2021-03-06

### Fixed

- Simplest case of [index var](https://github.com/plocket/docassemble-cucumber/issues/158) (i.e. `i`) question.

## [1.2.4] - 2021-03-03

### Fixed

- Race condition where puppeteer thinks the page has progressed but it really hasn't.

## [1.2.3] - 2021-02-07

### Fixed

- Options of dropdown fields created with objects are not found [#149](https://github.com/plocket/docassemble-cucumber/issues/149)

## [1.2.2] - 2021-02-03

### Fixed

- Signature field rows (`/sign`) are not used up all in one loop

### Added

- .env-example file to files that will be pushed to dependants

## [1.2.1] - 2021-01-26

### Fixed

- #79, race condition breaks story table scenarios (ex: MADE `rental agreement`)
- #115, order of table items matter - continue button pressed too soon
- #139, `scope.getField()` `set_to` doesn't find all the fields

## [1.2.0] - 2021-01-13

### Changed

- Reports are saved as `.txt` files instead of `.md` files.
- Reports are prettier.
- Story table: If there are only two columns needed in a table row, the table doesn't care which columns the second item is in. This is to allow generated tests to work without a human editing them.
- Automatically generated language tags now handle spaces.

### Fixed

- Broken error message - showed the wrong error.

## [1.1.0] - 2021-01-13

### Changed

- Skipped this version somehow. Was sure it was in there somewhere...

## [1.0.0] - 2021-01-13

### Added

- Steps for setting variables, interacting with elements, and observing (to be documented elsewhere TODO: add link)
- 'Story' table - a Step with a cucumber table that can set several variables until a specified `question id` is reached
- Translations support - many Steps that work with any language, including the 'story' table
- Reports about the order the pages appeared that are saved in [github artifacts](https://docs.github.com/en/free-pro-team@latest/actions/managing-workflow-runs/downloading-workflow-artifacts)
- Screenshots from scenarios that created errors
- Ability to download documents
- [Basic documentation for test writing](https://docs.google.com/document/d/1hkNr78mrU3Ha98tPUL4OKWi3eNnt-1Sba7L8470u06g/edit?usp=sharing)
- Ability for this repo to push all needed files to other repositories on which it has push permissions. Those files make sure the tests will get run by github. See the files outlined below:
- `example.feature` - an example test to get a project started
- `github/workflows/run_form_tests.yml` - Automated github workflow to run tests when code is pushed and a manual trigger for testing without needing to push
- `.gitignore` - ignores files that are generated by the tests and shouldn't be added to the repo
- `package.json` - keep up-to-date version of this test repository and hold scripts that the automated tests run
