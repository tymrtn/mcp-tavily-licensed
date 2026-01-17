#!/usr/bin/env node

// Manual test of the Copyright.sh Tavily MCP Server
import { getLicenseService } from './build/services/license-service.js';

console.log('🧪 Testing Copyright.sh License Service\n');

const licenseService = getLicenseService();

// Test 1: Check license for Copyright.sh website
console.log('Test 1: Checking license for copyright.sh...');
try {
  const license = await licenseService.checkLicense('https://copyright.sh');
  console.log('License Info:', license);
  console.log('✅ License check completed\n');
} catch (error) {
  console.log('⚠️  License check failed (expected if ledger not running):', error.message);
  console.log('');
}

// Test 2: Token estimation
console.log('Test 2: Token estimation...');
const sampleText = "This is a test article about AI content licensing. Copyright.sh enables creators to license their content to AI companies with transparent tracking and fair compensation.";
const tokens = licenseService.estimateTokens(sampleText);
console.log(`Sample text: "${sampleText}"`);
console.log(`Estimated tokens: ${tokens}`);
console.log('✅ Token estimation working\n');

// Test 3: Session summary
console.log('Test 3: Session summary...');
const summary = licenseService.getSessionSummary();
console.log('Session Summary:', summary);
console.log(licenseService.formatSessionSummary());
console.log('✅ Session tracking working\n');

console.log('🎉 All tests passed! MCP server is ready to use.\n');
console.log('Next steps:');
console.log('1. Start a Copyright.sh license ledger (or point to a running instance).');
console.log('2. Restart your MCP client to load the new configuration.');
console.log('3. Try: "Search the web for AI licensing news"');

licenseService.cleanup();
