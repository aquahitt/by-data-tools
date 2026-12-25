import '@fontsource/roboto/400.css';
import '@fontsource/roboto/500.css';
import '@material/web/button/filled-button.js';
import '@material/web/button/outlined-button.js';
import '@material/web/button/text-button.js';
import '@material/web/icon/icon.js';
import '@material/web/iconbutton/icon-button.js';
import '@material/web/select/outlined-select.js';
import '@material/web/select/select-option.js';
import '@material/web/textfield/outlined-text-field.js';
import './ui/theme.css';

import { ADDRESS_SET } from './formats/address';
import { ORGANIZATION_SET } from './formats/organization';
import { PERSONA_SET } from './formats/persona';
import { DEFAULT_TOOL_ID, findTool, type Tool, TOOLS, toolsByCategory } from './tools';
import { persistFormat, readStoredFormats, resolveFormatId } from './ui/formatState';
import { mdIcon } from './ui/icons';
import { mountTablePage } from './ui/tablePage';
import { mountDatasetPage } from './ui/datasetPage';
import { mountRecordsPage } from './ui/recordsPage';
import { resolveRoute } from './ui/router';
import { mountSidebar } from './ui/sidebar';
import { mountToolPage, type ToolPage } from './ui/toolPage';

const byId = (id: string) => document.getElementById(id) as HTMLElement;

const title = byId('tool-title');
const container = byId('tool');
const menuButton = byId('menu-button');
menuButton.append(mdIcon('menu'));
const sidebar = mountSidebar(byId('sidebar'), menuButton, byId('scrim'), byId('content'), toolsByCategory());

let current: { toolId: string; page: ToolPage | null } | null = null;

function show(): void {
  const route = resolveRoute(location.hash, location.search, TOOLS, DEFAULT_TOOL_ID);
  const tool = findTool(route.toolId)!;
  if (tool.page) {
    if (current?.toolId === tool.id) return;
    const firstRender = current === null;
    container.replaceChildren();
    if (tool.page === 'dataset') mountDatasetPage(container);
    else if (tool.page === 'table') mountTablePage(container);
    else mountRecordsPage(container, { persona: PERSONA_SET, organization: ORGANIZATION_SET, address: ADDRESS_SET }[tool.page], tool.id);
    current = { toolId: tool.id, page: null };
    showTitle(tool, firstRender);
    return;
  }
  const { stored, legacy } = readStoredFormats(tool.id);
  const formatId = resolveFormatId(tool.id, tool.formats, route.format, stored, legacy);
  persistFormat(tool.id, formatId);
  const format = tool.formats.find((f) => f.id === formatId)!;

  if (current?.toolId === tool.id && current.page) {
    current.page.setFormat(format);
    return;
  }

  const firstRender = current === null;
  container.replaceChildren();
  const page = mountToolPage(container, tool, format, (id) => {
    persistFormat(tool.id, id);
    page.setFormat(tool.formats.find((f) => f.id === id)!);
  });
  current = { toolId: tool.id, page };
  showTitle(tool, firstRender);
}

function showTitle(tool: Tool, firstRender: boolean): void {
  title.textContent = tool.title;
  document.title = `${tool.title} — by-data-tools`;
  sidebar.setActive(tool.id);
  if (!firstRender) title.focus();
}

window.addEventListener('hashchange', show);
show();
