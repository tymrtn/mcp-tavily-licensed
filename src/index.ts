#!/usr/bin/env node

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {CallToolRequestSchema, ListToolsRequestSchema, Tool} from "@modelcontextprotocol/sdk/types.js";
import axios from "axios";
import dotenv from "dotenv";
import { McpError, ErrorCode } from "@modelcontextprotocol/sdk/types.js";
import yargs from 'yargs';
import { hideBin } from 'yargs/helpers';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getLicenseService } from './services/license-service.js';
import { licensedFetchText } from './services/licensed-fetcher.js';
import type {
  TavilyResponse,
  TavilyCrawlResponse,
  TavilyMapResponse,
  EnrichedResult,
  LicenseStage,
  Distribution,
  LicensedFetchResult,
  LicenseInfo
} from './types.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

class CopyrightTavilyClient {
  private server: Server;
  private axiosInstance;
  private licenseService;
  private apiKey: string;
  private baseURLs = {
    search: 'https://api.tavily.com/search',
    extract: 'https://api.tavily.com/extract',
    crawl: 'https://api.tavily.com/crawl',
    map: 'https://api.tavily.com/map'
  };

  constructor(apiKey: string) {
    if (!apiKey) {
      throw new Error("TAVILY_API_KEY environment variable is required to start the MCP server");
    }

    this.apiKey = apiKey;
    this.server = new Server(
      {
        name: "copyrightsh-tavily-licensed-mcp",
        version: "1.0.0-alpha.1",
      },
      {
        capabilities: {
          tools: {},
        },
      }
    );

    this.axiosInstance = axios.create({
      headers: {
        'accept': 'application/json',
        'content-type': 'application/json',
        'Authorization': `Bearer ${this.apiKey}`,
        'X-Client-Source': 'Copyright.sh-MCP'
      }
    });

    this.licenseService = getLicenseService();

    this.setupHandlers();
    this.setupErrorHandling();
  }

  private setupErrorHandling(): void {
    this.server.onerror = (error) => {
      console.error("[MCP Error]", error);
    };

    process.on('SIGINT', async () => {
      this.licenseService.cleanup();
      await this.server.close();
      process.exit(0);
    });

    process.on('SIGTERM', async () => {
      this.licenseService.cleanup();
      await this.server.close();
      process.exit(0);
    });
  }

  private setupHandlers(): void {
    this.setupToolHandlers();
  }

  private setupToolHandlers(): void {
    this.server.setRequestHandler(ListToolsRequestSchema, async () => {
      const tools: Tool[] = [
        {
          name: "copyrightish-search",
          description: "🔍 AI-licensed web search - Automatically tracks licenses and compensates creators. Powered by Tavily search engine with Copyrightish license discovery.",
          inputSchema: {
            type: "object",
            properties: {
              query: {
                type: "string",
                description: "Search query"
              },
              search_depth: {
                type: "string",
                enum: ["basic","advanced"],
                description: "The depth of the search. It can be 'basic' or 'advanced'",
                default: "basic"
              },
              topic : {
                type: "string",
                enum: ["general","news"],
                description: "The category of the search. This will determine which of our agents will be used for the search",
                default: "general"
              },
              days: {
                type: "number",
                description: "The number of days back from the current date to include in the search results. This specifies the time frame of data to be retrieved. Please note that this feature is only available when using the 'news' search topic",
                default: 3
              },
              max_results: {
                type: "number",
                description: "The maximum number of search results to return",
                default: 10,
                minimum: 5,
                maximum: 20
              },
              include_raw_content: {
                type: "boolean",
                description: "Include the cleaned and parsed HTML content of each search result",
                default: false,
              },
              include_domains: {
                type: "array",
                items: { type: "string" },
                description: "A list of domains to specifically include in the search results",
                default: []
              },
              exclude_domains: {
                type: "array",
                items: { type: "string" },
                description: "List of domains to specifically exclude",
                default: []
              },
              fetch: {
                type: "boolean",
                description: "If true: fetch each result URL directly with x402 support and log usage from fetched content",
                default: false
              },
              stage: {
                type: "string",
                enum: ["infer", "embed", "tune", "train"],
                description: "License stage for usage logging and x402 acquisition",
                default: "infer"
              },
              distribution: {
                type: "string",
                enum: ["private", "public"],
                description: "License distribution for usage logging and x402 acquisition",
                default: "private"
              },
              estimated_tokens: {
                type: "number",
                description: "Token estimate used for x402 license acquisition",
                default: 1500
              },
              max_chars: {
                type: "number",
                description: "Max chars to return per fetched document when fetch=true",
                default: 200000
              },
              payment_method: {
                type: "string",
                enum: ["account_balance", "x402"],
                description: "Preferred payment rail when an x402 offer is encountered",
                default: "account_balance"
              }
            },
            required: ["query"]
          }
        },
        {
          name: "copyrightish-extract",
          description: "📄 Extract web content with license tracking - Retrieves content from URLs while checking Copyright.sh licenses and logging token usage.",
          inputSchema: {
            type: "object",
            properties: {
              urls: {
                type: "array",
                items: { type: "string" },
                description: "List of URLs to extract content from"
              },
              extract_depth: {
                type: "string",
                enum: ["basic","advanced"],
                description: "Depth of extraction - 'basic' or 'advanced'",
                default: "basic"
              },
              format: {
                type: "string",
                enum: ["markdown","text"],
                description: "The format of the extracted web page content",
                default: "markdown"
              },
              fetch: {
                type: "boolean",
                description: "If true: bypass Tavily extraction and fetch directly with x402 support",
                default: false
              },
              stage: {
                type: "string",
                enum: ["infer", "embed", "tune", "train"],
                default: "infer"
              },
              distribution: {
                type: "string",
                enum: ["private", "public"],
                default: "private"
              },
              estimated_tokens: {
                type: "number",
                description: "Token estimate used for x402 license acquisition",
                default: 1500
              },
              max_chars: {
                type: "number",
                description: "Max chars to return per fetched document when fetch=true",
                default: 200000
              },
              payment_method: {
                type: "string",
                enum: ["account_balance", "x402"],
                default: "account_balance"
              }
            },
            required: ["urls"]
          }
        },
        {
          name: "copyrightish-crawl",
          description: "🕷️ Deep website crawl with license tracking - Systematically crawls websites while checking licenses on every page and aggregating token usage.",
          inputSchema: {
            type: "object",
            properties: {
              url: {
                type: "string",
                description: "The root URL to begin the crawl"
              },
              max_depth: {
                type: "integer",
                description: "Max depth of the crawl",
                default: 1,
                minimum: 1
              },
              max_breadth: {
                type: "integer",
                description: "Max number of links to follow per level",
                default: 20,
                minimum: 1
              },
              limit: {
                type: "integer",
                description: "Total number of links the crawler will process before stopping",
                default: 50,
                minimum: 1
              },
              instructions: {
                type: "string",
                description: "Natural language instructions for the crawler"
              },
              fetch: {
                type: "boolean",
                description: "If true: re-fetch crawled URLs directly with x402 support",
                default: false
              },
              stage: {
                type: "string",
                enum: ["infer", "embed", "tune", "train"],
                default: "infer"
              },
              distribution: {
                type: "string",
                enum: ["private", "public"],
                default: "private"
              },
              estimated_tokens: {
                type: "number",
                description: "Token estimate used for x402 license acquisition",
                default: 1500
              },
              max_chars: {
                type: "number",
                description: "Max chars to return per fetched document when fetch=true",
                default: 200000
              },
              payment_method: {
                type: "string",
                enum: ["account_balance", "x402"],
                default: "account_balance"
              }
            },
            required: ["url"]
          }
        },
        {
          name: "copyrightish-map",
          description: "🗺️ Map website structure - Discover all URLs on a website for license analysis and content inventory.",
          inputSchema: {
            type: "object",
            properties: {
              url: {
                type: "string",
                description: "The root URL to begin the mapping"
              },
              max_depth: {
                type: "integer",
                description: "Max depth of the mapping",
                default: 1,
                minimum: 1
              },
              limit: {
                type: "integer",
                description: "Total number of links to process before stopping",
                default: 50,
                minimum: 1
              }
            },
            required: ["url"]
          }
        },
      ];
      return { tools };
    });

    this.server.setRequestHandler(CallToolRequestSchema, async (request) => {
      try {
        const args = request.params.arguments ?? {};

        switch (request.params.name) {
          case "copyrightish-search":
            return await this.handleSearch(args);

          case "copyrightish-extract":
            return await this.handleExtract(args);

          case "copyrightish-crawl":
            return await this.handleCrawl(args);

          case "copyrightish-map":
            return await this.handleMap(args);

          default:
            throw new McpError(
              ErrorCode.MethodNotFound,
              `Unknown tool: ${request.params.name}`
            );
        }
      } catch (error: any) {
        if (axios.isAxiosError(error)) {
          return {
            content: [{
              type: "text",
              text: `Tavily API error: ${error.response?.data?.message ?? error.message}`
            }],
            isError: true,
          }
        }
        throw error;
      }
    });
  }

  private getFetchOptions(args: any): {
    fetch: boolean;
    stage: LicenseStage;
    distribution: Distribution;
    estimatedTokens: number;
    maxChars: number;
    paymentMethod: 'account_balance' | 'x402';
  } {
    return {
      fetch: Boolean(args.fetch ?? false),
      stage: (args.stage ?? 'infer') as LicenseStage,
      distribution: (args.distribution ?? 'private') as Distribution,
      estimatedTokens: Number(args.estimated_tokens ?? 1500),
      maxChars: Number(args.max_chars ?? 200000),
      paymentMethod: (args.payment_method ?? 'account_balance') as 'account_balance' | 'x402'
    };
  }

  private buildUsageLicense(url: string, license?: LicenseInfo, fetched?: LicensedFetchResult): LicenseInfo | undefined {
    if (license?.license_version_id) {
      return license;
    }

    if (fetched?.acquire?.license_version_id) {
      return {
        url,
        license_found: true,
        action: 'allow',
        license_version_id: fetched.acquire.license_version_id,
        license_sig: fetched.acquire.license_sig,
        license_type: 'x402'
      };
    }

    return license;
  }

  private async logUsageFromContent(
    url: string,
    content: string,
    license: LicenseInfo | undefined,
    stage: LicenseStage,
    distribution: Distribution
  ): Promise<void> {
    if (!license) return;

    const tokens = this.licenseService.estimateTokens(content);
    if (tokens === 0) return;

    await this.licenseService.logUsage(url, tokens, license, stage, distribution);
  }

  private formatFetchedResult(fetched?: LicensedFetchResult): string[] {
    if (!fetched) return [];

    const lines: string[] = [];
    lines.push(`Fetched Status: ${fetched.status} (${fetched.final_url})`);

    if (fetched.content_text) {
      const preview = fetched.content_text.length > 200
        ? `${fetched.content_text.substring(0, 200)}...`
        : fetched.content_text;
      lines.push(`Fetched Content: ${preview}`);
    }

    if (fetched.acquire) {
      lines.push(`x402 Licensed URL: ${fetched.acquire.licensed_url}`);
      lines.push(`x402 Cost: ${fetched.acquire.cost} ${fetched.acquire.currency}`);
    }

    if (fetched.error) {
      lines.push(`Fetch Error: ${fetched.error}`);
    }

    return lines;
  }

  private async handleSearch(args: any) {
    // If country is set, ensure topic is general
    if (args.country) {
      args.topic = "general";
    }

    const { fetch, stage, distribution, estimatedTokens, maxChars, paymentMethod } = this.getFetchOptions(args);

    const response = await this.search({
      query: args.query,
      search_depth: args.search_depth,
      topic: args.topic,
      days: args.days,
      max_results: args.max_results,
      include_raw_content: args.include_raw_content,
      include_domains: Array.isArray(args.include_domains) ? args.include_domains : [],
      exclude_domains: Array.isArray(args.exclude_domains) ? args.exclude_domains : [],
      country: args.country
    });

    const urls = response.results.map((result) => result.url);
    const licenses = await this.licenseService.checkLicenseBatch(urls);
    const fetchedByUrl: Record<string, LicensedFetchResult> = {};

    if (fetch) {
      for (const url of urls) {
        const fetched = await licensedFetchText(url, {
          ledger: this.licenseService,
          stage,
          distribution,
          estimatedTokens,
          maxChars,
          paymentMethod
        });
        fetchedByUrl[url] = fetched;

        if (fetched.content_text && fetched.status >= 200 && fetched.status < 300) {
          const usageLicense = this.buildUsageLicense(url, licenses.get(url), fetched);
          await this.logUsageFromContent(url, fetched.content_text, usageLicense, stage, distribution);
        }
      }
    } else {
      for (const result of response.results) {
        const license = licenses.get(result.url);
        if (license) {
          await this.logUsageFromContent(
            result.url,
            result.content || result.raw_content || '',
            license,
            stage,
            distribution
          );
        }
      }
    }

    const enriched: EnrichedResult[] = response.results.map((result) => {
      const license = licenses.get(result.url);
      const fetched = fetchedByUrl[result.url];
      const tracked = Boolean(license?.license_version_id || fetched?.acquire?.license_version_id);

      return {
        ...result,
        fetched: fetch ? fetched : undefined,
        copyright_license: license ? {
          action: license.action,
          distribution: license.distribution,
          price: license.price,
          tracked,
          license_url: license.license_found ? `https://copyright.sh/license/${license.url}` : undefined,
          error: license.error,
          license_type: license.license_type
        } : undefined
      };
    });

    return {
      content: [{
        type: "text",
        text: this.formatSearchResults(response, enriched)
      }]
    };
  }

  private async handleExtract(args: any) {
    const { fetch, stage, distribution, estimatedTokens, maxChars, paymentMethod } = this.getFetchOptions(args);
    const urls = args.urls as string[];
    const licenses = await this.licenseService.checkLicenseBatch(urls);

    let response: any;
    const fetchedByUrl: Record<string, LicensedFetchResult> = {};

    if (fetch) {
      const results: Array<{ url: string; content?: string; raw_content?: string }> = [];
      for (const url of urls) {
        const fetched = await licensedFetchText(url, {
          ledger: this.licenseService,
          stage,
          distribution,
          estimatedTokens,
          maxChars,
          paymentMethod
        });
        fetchedByUrl[url] = fetched;

        if (fetched.content_text && fetched.status >= 200 && fetched.status < 300) {
          const usageLicense = this.buildUsageLicense(url, licenses.get(url), fetched);
          await this.logUsageFromContent(url, fetched.content_text, usageLicense, stage, distribution);
        }

        results.push({
          url,
          content: fetched.content_text || '',
          raw_content: fetched.content_text || ''
        });
      }
      response = { results };
    } else {
      response = await this.extract({
        urls: args.urls,
        extract_depth: args.extract_depth,
        format: args.format
      });

      for (const result of response.results) {
        const license = licenses.get(result.url);
        if (license) {
          await this.logUsageFromContent(
            result.url,
            result.content || result.raw_content || '',
            license,
            stage,
            distribution
          );
        }
      }
    }

    return {
      content: [{
        type: "text",
        text: this.formatExtractResults(response, licenses, fetch ? fetchedByUrl : undefined)
      }]
    };
  }

  private async handleCrawl(args: any) {
    const { fetch, stage, distribution, estimatedTokens, maxChars, paymentMethod } = this.getFetchOptions(args);
    const crawlResponse = await this.crawl({
      url: args.url,
      max_depth: args.max_depth,
      max_breadth: args.max_breadth,
      limit: args.limit,
      instructions: args.instructions,
      extract_depth: args.extract_depth,
      format: args.format
    });

    // Check licenses for crawled pages
    const urls = crawlResponse.results.map(r => r.url);
    const licenses = await this.licenseService.checkLicenseBatch(urls);
    const fetchedByUrl: Record<string, LicensedFetchResult> = {};

    if (fetch) {
      for (const result of crawlResponse.results) {
        const fetched = await licensedFetchText(result.url, {
          ledger: this.licenseService,
          stage,
          distribution,
          estimatedTokens,
          maxChars,
          paymentMethod
        });
        fetchedByUrl[result.url] = fetched;

        if (fetched.content_text && fetched.status >= 200 && fetched.status < 300) {
          const usageLicense = this.buildUsageLicense(result.url, licenses.get(result.url), fetched);
          await this.logUsageFromContent(result.url, fetched.content_text, usageLicense, stage, distribution);
        }
      }
    } else {
      for (const result of crawlResponse.results) {
        const license = licenses.get(result.url);
        if (license) {
          await this.logUsageFromContent(
            result.url,
            result.raw_content || '',
            license,
            stage,
            distribution
          );
        }
      }
    }

    return {
      content: [{
        type: "text",
        text: this.formatCrawlResults(crawlResponse, licenses, fetch ? fetchedByUrl : undefined)
      }]
    };
  }

  private async handleMap(args: any) {
    const mapResponse = await this.map({
      url: args.url,
      max_depth: args.max_depth,
      limit: args.limit
    });

    // Map operations are lightweight - just return URLs
    return {
      content: [{
        type: "text",
        text: this.formatMapResults(mapResponse)
      }]
    };
  }

  async run(): Promise<void> {
    const transport = new StdioServerTransport();
    await this.server.connect(transport);
    console.error("Copyright.sh Tavily MCP server running on stdio");
    console.error(`License tracking: ${this.licenseService.getSessionSummary().tracking_enabled ? 'ENABLED' : 'DISABLED'}`);
  }

  // Original Tavily API methods (unchanged)
  async search(params: any): Promise<TavilyResponse> {
    try {
      const response = await this.axiosInstance.post(this.baseURLs.search, {
        ...params,
        api_key: this.apiKey,
      });
      return response.data;
    } catch (error: any) {
      if (error.response?.status === 401) {
        throw new Error('Invalid API key');
      } else if (error.response?.status === 429) {
        throw new Error('Usage limit exceeded');
      }
      throw error;
    }
  }

  async extract(params: any): Promise<any> {
    try {
      const response = await this.axiosInstance.post(this.baseURLs.extract, {
        ...params,
        api_key: this.apiKey
      });
      return response.data;
    } catch (error: any) {
      if (error.response?.status === 401) {
        throw new Error('Invalid API key');
      }
      throw error;
    }
  }

  async crawl(params: any): Promise<TavilyCrawlResponse> {
    try {
      const response = await this.axiosInstance.post(this.baseURLs.crawl, {
        ...params,
        api_key: this.apiKey
      });
      return response.data;
    } catch (error: any) {
      if (error.response?.status === 401) {
        throw new Error('Invalid API key');
      }
      throw error;
    }
  }

  async map(params: any): Promise<TavilyMapResponse> {
    try {
      const response = await this.axiosInstance.post(this.baseURLs.map, {
        ...params,
        api_key: this.apiKey
      });
      return response.data;
    } catch (error: any) {
      if (error.response?.status === 401) {
        throw new Error('Invalid API key');
      }
      throw error;
    }
  }

  // Formatting methods with license metadata
  private formatSearchResults(response: TavilyResponse, enriched: EnrichedResult[]): string {
    const output: string[] = [];

    if (response.answer) {
      output.push(`Answer: ${response.answer}`);
      output.push('');
    }

    output.push('Search Results:');
    output.push('');

    enriched.forEach((result, index) => {
      output.push(`[${index + 1}] ${result.title}`);
      output.push(`URL: ${result.url}`);
      output.push(`Content: ${result.content}`);

      if (result.fetched) {
        output.push(...this.formatFetchedResult(result.fetched));
      }

      if (result.copyright_license) {
        const tokens = this.licenseService.estimateTokens(
          result.fetched?.content_text || result.content || ''
        );
        output.push(this.licenseService.formatLicenseInfo({
          url: result.url,
          license_found: result.copyright_license.action !== 'unknown',
          action: result.copyright_license.action,
          distribution: result.copyright_license.distribution as any,
          price: result.copyright_license.price,
          license_version_id: result.copyright_license.tracked ? 1 : undefined,
          license_type: result.copyright_license.license_type
        }, tokens));
      }

      output.push('');
    });

    // Add session summary
    output.push(this.licenseService.formatSessionSummary());

    return output.join('\n');
  }

  private formatExtractResults(
    response: any,
    licenses: Map<string, any>,
    fetchedByUrl?: Record<string, LicensedFetchResult>
  ): string {
    const output: string[] = [];

    output.push('Extracted Content:');
    output.push('');

    response.results.forEach((result: any, index: number) => {
      const license = licenses.get(result.url);
      const fetched = fetchedByUrl ? fetchedByUrl[result.url] : undefined;
      const tokens = this.licenseService.estimateTokens(
        fetched?.content_text || result.content || result.raw_content || ''
      );

      output.push(`[${index + 1}] ${result.url}`);
      output.push(result.content || result.raw_content || '(no content)');

      if (fetched) {
        output.push(...this.formatFetchedResult(fetched));
      }

      if (license) {
        output.push(this.licenseService.formatLicenseInfo(license, tokens));
      }

      output.push('');
    });

    output.push(this.licenseService.formatSessionSummary());

    return output.join('\n');
  }

  private formatCrawlResults(
    response: TavilyCrawlResponse,
    licenses: Map<string, any>,
    fetchedByUrl?: Record<string, LicensedFetchResult>
  ): string {
    const output: string[] = [];

    output.push(`Crawl Results for: ${response.base_url}`);
    output.push('');

    response.results.forEach((page, index) => {
      const license = licenses.get(page.url);
      const fetched = fetchedByUrl ? fetchedByUrl[page.url] : undefined;
      const tokens = this.licenseService.estimateTokens(fetched?.content_text || page.raw_content || '');

      output.push(`[${index + 1}] ${page.url}`);

      const preview = page.raw_content?.length > 200
        ? page.raw_content.substring(0, 200) + "..."
        : page.raw_content;
      output.push(`Content: ${preview || '(no content)'}`);

      if (fetched) {
        output.push(...this.formatFetchedResult(fetched));
      }

      if (license) {
        output.push(this.licenseService.formatLicenseInfo(license, tokens));
      }

      output.push('');
    });

    output.push(this.licenseService.formatSessionSummary());

    return output.join('\n');
  }

  private formatMapResults(response: TavilyMapResponse): string {
    const output: string[] = [];

    output.push(`Site Map for: ${response.base_url}`);
    output.push(`Found ${response.results.length} pages`);
    output.push('');

    response.results.forEach((url, index) => {
      output.push(`[${index + 1}] ${url}`);
    });

    return output.join('\n');
  }
}

// CLI interface
interface Arguments {
  'list-tools': boolean;
  init: boolean;
  'setup-pay': boolean;
  doctor: boolean;
  'env-path'?: string;
  'mcp-config'?: string;
  _: (string | number)[];
  $0: string;
}

function listTools(): void {
  const tools = [
    {
      name: "copyrightish-search",
      description: "🔍 AI-licensed web search with automatic license tracking"
    },
    {
      name: "copyrightish-extract",
      description: "📄 Extract content from URLs with license checking"
    },
    {
      name: "copyrightish-crawl",
      description: "🕷️ Deep website crawl with per-page license tracking"
    },
    {
      name: "copyrightish-map",
      description: "🗺️ Map website structure for license analysis"
    }
  ];

  console.log("Copyright.sh Tavily MCP - Available tools:");
  console.log("");
  tools.forEach(tool => {
    console.log(`- ${tool.name}`);
    console.log(`  ${tool.description}`);
    console.log("");
  });
  process.exit(0);
}

function renderEnvTemplate(): string {
  return [
    '# MCP Tavily + Copyright.sh',
    'TAVILY_API_KEY=tvly-your-key-here',
    'COPYRIGHTSH_LEDGER_API=https://ledger.copyright.sh',
    'COPYRIGHTSH_LEDGER_API_KEY=cs-ledger-your-key-here',
    'ENABLE_LICENSE_TRACKING=true',
    'LICENSE_CHECK_TIMEOUT_MS=5000',
    'LICENSE_ACQUIRE_TIMEOUT_MS=8000',
    'USAGE_LOG_TIMEOUT_MS=3000',
    'FETCH_TIMEOUT_MS=12000',
    'ENABLE_LICENSE_CACHE=true',
    'LICENSE_CACHE_TTL_SECONDS=300',
    ''
  ].join('\n');
}

function ensureEnv(envPath: string): void {
  if (fs.existsSync(envPath)) {
    console.log(`Env file already exists at ${envPath}`);
    return;
  }

  fs.writeFileSync(envPath, renderEnvTemplate(), { encoding: 'utf8' });
  console.log(`Created env template at ${envPath}`);
}

function mergeMcpConfig(configPath: string, buildPath: string): void {
  let config: any = {};

  if (fs.existsSync(configPath)) {
    try {
      config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    } catch (error: any) {
      console.error(`Failed to parse existing MCP config at ${configPath}:`, error.message);
      return;
    }
  }

  if (!config.mcpServers) {
    config.mcpServers = {};
  }

  const serverName = 'copyrightsh-tavily-licensed-mcp';
  const defaultEntry = {
    autoApprove: [
      'copyrightish-search',
      'copyrightish-extract',
      'copyrightish-crawl',
      'copyrightish-map'
    ],
    disabled: false,
    timeout: 60,
    type: 'stdio',
    command: 'node',
    args: [buildPath],
    env: {
      TAVILY_API_KEY: 'tvly-your-key-here',
      COPYRIGHTSH_LEDGER_API: 'https://ledger.copyright.sh',
      COPYRIGHTSH_LEDGER_API_KEY: 'cs-ledger-your-key-here',
      ENABLE_LICENSE_TRACKING: 'true',
      LICENSE_CHECK_TIMEOUT_MS: '5000',
      LICENSE_ACQUIRE_TIMEOUT_MS: '8000',
      USAGE_LOG_TIMEOUT_MS: '3000',
      FETCH_TIMEOUT_MS: '12000',
      ENABLE_LICENSE_CACHE: 'true',
      LICENSE_CACHE_TTL_SECONDS: '300'
    }
  };

  const existing = config.mcpServers[serverName] || {};
  const mergedEnv = { ...defaultEntry.env, ...(existing.env || {}) };

  config.mcpServers[serverName] = {
    ...defaultEntry,
    ...existing,
    env: mergedEnv
  };

  fs.writeFileSync(configPath, JSON.stringify(config, null, 2), { encoding: 'utf8' });
  console.log(`Updated MCP config at ${configPath} with server "${serverName}"`);
}

async function handleInit(envPath: string, configPath: string): Promise<void> {
  const resolvedEnvPath = path.isAbsolute(envPath) ? envPath : path.join(projectRoot, envPath);
  const resolvedConfigPath = path.isAbsolute(configPath) ? configPath : path.join(projectRoot, configPath);
  const buildPath = path.join(projectRoot, 'build', 'index.js');

  console.log('🔧 Initializing MCP config...');
  ensureEnv(resolvedEnvPath);
  mergeMcpConfig(resolvedConfigPath, buildPath);
  console.log('Init complete. Fill in API keys, then run `npm run build` and add to Claude via .mcp.json if not already loaded.');
}

async function handleSetupPay(): Promise<void> {
  console.log("💳 Setup Pay (current path)");
  console.log("1) Top up an AI company balance via dashboard/ledger and set COPYRIGHTSH_LEDGER_API_KEY.");
  console.log("2) Enable auto-reload thresholds in ledger (coming soon to CLI).");
  console.log("3) Wallet/x402 flow will land next; today all payments use account balance.");
}

async function handleDoctor(): Promise<void> {
  const issues: string[] = [];
  const tavilyKey = process.env.TAVILY_API_KEY;
  const ledgerApi = process.env.COPYRIGHTSH_LEDGER_API || 'https://ledger.copyright.sh';
  const ledgerKey = process.env.COPYRIGHTSH_LEDGER_API_KEY;

  if (!tavilyKey) {
    issues.push('TAVILY_API_KEY missing');
  }
  if (!ledgerKey) {
    issues.push('COPYRIGHTSH_LEDGER_API_KEY missing (required for license discovery/logging)');
  }

  console.log("🩺 MCP Doctor");
  console.log(`- TAVILY_API_KEY: ${tavilyKey ? `set (${tavilyKey.slice(0, 4)}…)` : 'MISSING'}`);
  console.log(`- COPYRIGHTSH_LEDGER_API: ${ledgerApi}`);
  console.log(`- COPYRIGHTSH_LEDGER_API_KEY: ${ledgerKey ? `set (${ledgerKey.slice(0, 4)}…)` : 'MISSING'}`);
  console.log(`- LICENSE_TRACKING: ${process.env.ENABLE_LICENSE_TRACKING === 'false' ? 'disabled' : 'enabled'}`);

  if (issues.length > 0) {
    console.log(`Status: ❌ ${issues.join('; ')}`);
    process.exit(1);
  } else {
    console.log('Status: ✅ Ready to start MCP server');
  }
}

async function main() {
  const argv = yargs(hideBin(process.argv))
    .option('list-tools', {
      type: 'boolean',
      description: 'List all available tools and exit',
      default: false
    })
    .option('init', {
      type: 'boolean',
      description: 'Initialize MCP with env placeholders for payment-enabled setup',
      default: false
    })
    .option('setup-pay', {
      type: 'boolean',
      description: 'Open payment setup flow (card/PayPal/wallet) – placeholder',
      default: false
    })
    .option('doctor', {
      type: 'boolean',
      description: 'Run environment checks for Tavily + Copyright.sh ledger',
      default: false
    })
    .option('env-path', {
      type: 'string',
      description: 'Path for generated env file (default: .env in project root)',
      default: '.env'
    })
    .option('mcp-config', {
      type: 'string',
      description: 'Path to .mcp.json to create/update',
      default: '.mcp.json'
    })
    .help()
    .parse() as Arguments;

  if (argv['list-tools']) {
    listTools();
    return;
  }
  if (argv.init) {
    await handleInit(argv['env-path'] || '.env', argv['mcp-config'] || '.mcp.json');
    return;
  }
  if (argv['setup-pay']) {
    await handleSetupPay();
    return;
  }
  if (argv.doctor) {
    await handleDoctor();
    return;
  }

  const apiKey = process.env.TAVILY_API_KEY;
  if (!apiKey) {
    console.error("TAVILY_API_KEY is required to start the MCP server. Run with --init for setup guidance.");
    process.exit(1);
  }

  // Start the server
  const server = new CopyrightTavilyClient(apiKey);
  server.run().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
