import { pathToFileURL } from "node:url";
const dep = "D:/chengxu/Clinic Management System/apps/doctor-web/node_modules";
const { createServer } = await import(pathToFileURL(dep+"/vite/dist/node/index.js"));
const { default: react } = await import(pathToFileURL(dep+"/@vitejs/plugin-react/dist/index.js"));
const server = await createServer({ root: "C:/Temp/aci0396r1-visual", envDir: "C:/Temp/aci0396r1-visual", configFile: false, plugins: [react()], resolve: { alias: [{ find: "@ai-clinic/ui", replacement: "C:/Temp/c396r1/packages/ui/src/index.tsx" }, { find: /^react$/, replacement: dep+"/react/index.js" }, { find: "react/jsx-runtime", replacement: dep+"/react/jsx-runtime.js" }, { find: "react/jsx-dev-runtime", replacement: dep+"/react/jsx-dev-runtime.js" }, { find: "react-dom/client", replacement: dep+"/react-dom/client.js" }, { find: /^react-dom$/, replacement: dep+"/react-dom/index.js" }] }, server: { host: "127.0.0.1", port: 18696, strictPort: true, fs: { allow: ["C:/Temp/c396r1", "C:/Temp/aci0396r1-visual", dep, "D:/chengxu/Clinic Management System/node_modules"] } } });
await server.listen();server.printUrls();

