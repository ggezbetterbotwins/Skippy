'use strict'
// Playwright injects --password-store=basic in its Electron loader.
// Restore normal OS backend detection before Electron becomes ready.
const {app}=require('electron')
app.commandLine.removeSwitch('password-store')
app.commandLine.removeSwitch('use-mock-keychain')
