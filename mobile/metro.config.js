// Metro: the app also uses pure TypeScript from the website (../src/lib: types,
// translations, chat helpers), so the parent folder is watched and "@/..." maps there.
const path = require("path");
const { getDefaultConfig } = require("expo/metro-config");

const projectRoot = __dirname;
const webSrc = path.resolve(projectRoot, "../src");
const config = getDefaultConfig(projectRoot);

config.watchFolders = [webSrc];
config.resolver.nodeModulesPaths = [path.resolve(projectRoot, "node_modules")];
config.resolver.extraNodeModules = { "@": webSrc };
const upstream = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName.startsWith("@/")) {
    return context.resolveRequest(context, path.join(webSrc, moduleName.slice(2)), platform);
  }
  if (moduleName.startsWith("~/")) {
    return context.resolveRequest(context, path.join(projectRoot, "src", moduleName.slice(2)), platform);
  }
  return (upstream ?? context.resolveRequest)(context, moduleName, platform);
};

module.exports = config;
