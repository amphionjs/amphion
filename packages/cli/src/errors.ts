import { Exception } from '@amphion/core'

// The errors @amphion/cli throws. Each has a stable code and a hint that says how to fix it.

/** No command has the name that was typed. */
export class CommandNotFoundException extends Exception {
  static override code: string | undefined = 'E_COMMAND_NOT_FOUND'
  static override help: string | undefined = 'Run node lyre.ts list to see every command.'
}

/** A command's `static signature` cannot be parsed. */
export class InvalidCommandSignatureException extends Exception {
  static override code: string | undefined = 'E_INVALID_COMMAND_SIGNATURE'
  static override help: string | undefined =
    "Signatures look like 'make:model {name} {--m|migration} {--queue=}'."
}

/** The arguments or options typed on the command line do not match the signature. */
export class InvalidCommandInputException extends Exception {
  static override code: string | undefined = 'E_INVALID_COMMAND_INPUT'
}

/** A command asked for an argument or option its signature does not declare. */
export class UnknownArgumentException extends Exception {
  static override code: string | undefined = 'E_UNKNOWN_ARGUMENT'
  static override help: string | undefined =
    "Declare it in the command's static signature, or check the spelling."
}

/** A prompt needs an answer, but nobody can type one (no terminal, or `--no-interaction`). */
export class NonInteractivePromptException extends Exception {
  static override code: string | undefined = 'E_PROMPT_NON_INTERACTIVE'
  static override help: string | undefined =
    'Pass the value as an argument or option, or run the command in a terminal without --no-interaction.'
}

/** The user cancelled a prompt (Ctrl+C or Escape). */
export class PromptCancelledException extends Exception {
  static override code: string | undefined = 'E_PROMPT_CANCELLED'
}

/** A generator would overwrite a file that already exists. */
export class FileExistsException extends Exception {
  static override code: string | undefined = 'E_FILE_EXISTS'
  static override help: string | undefined = 'Pass --force to overwrite it.'
}

/** A name passed to a generator is not a valid class or file name. */
export class InvalidNameException extends Exception {
  static override code: string | undefined = 'E_INVALID_NAME'
  static override help: string | undefined =
    'Use letters, digits and underscores, with / between folders: Admin/UsersController.'
}

/** A command stopped on purpose with `this.fail()`. */
export class CommandFailedException extends Exception {
  static override code: string | undefined = 'E_COMMAND_FAILED'
}
