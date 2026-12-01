/**
 * @amphion/cli: the lyre command kernel, the Artisan of the Amphion framework. Laravel-style
 * signatures on `util.parseArgs`, output helpers, prompts (@clack/prompts), the make:*
 * generators, key:generate, serve and the tinker REPL.
 */

export { Command, type CommandClass, type CommandContext } from './command.ts'
export { type CommandDescription, describeCommand } from './describe.ts'
export {
  CommandFailedException,
  CommandNotFoundException,
  FileExistsException,
  InvalidCommandInputException,
  InvalidCommandSignatureException,
  InvalidNameException,
  NonInteractivePromptException,
  PromptCancelledException,
  UnknownArgumentException,
} from './errors.ts'
export { GeneratorCommand, type ParsedName, parseClassName, renderStub } from './generator.ts'
export { addConfigType, addImport, addProvider } from './insert.ts'
export {
  type CallOptions,
  type CallResult,
  ClosureCommand,
  type ClosureHandler,
  type CommandEntry,
  ConsoleKernel,
  Lyre,
  type LyreFacade,
  PendingClosureCommand,
  type RunOptions,
  renderError,
  splitCommandLine,
} from './kernel.ts'
export { nullStream, Output, type OutputOptions, ProgressBar, type Style } from './output.ts'
export {
  type ArgumentValue,
  type CommandInput,
  GLOBAL_OPTIONS,
  type OptionValue,
  parseInput,
} from './parse.ts'
export {
  type AskOptions,
  ClackPrompter,
  type ClackPrompterOptions,
  type FakeAnswer,
  FakePrompter,
  NonInteractivePrompter,
  type Prompter,
} from './prompts.ts'
export {
  type ArgumentDefinition,
  type CommandDefinition,
  type OptionDefinition,
  parseSignature,
} from './signature.ts'
export { STUBS } from './stubs.ts'
