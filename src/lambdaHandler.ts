import { handlers } from "./handlers/handlers.js";
import { BaseError } from "./errors.js";
import { APIInterface } from "./API.js";
import fs from "fs";
import mime from "mime-types";
import { InputHandler } from "./handlers/inputHandler.js";
import { Response } from "./response.js";

export interface LambdaResponse {
  statusCode: number;
  headers?: Record<string, string>;
  body?: string;
}

export const handleLambdaTrigger = async (
  input: any,
  target: APIInterface,
): Promise<LambdaResponse> => {
  let handler: InputHandler;
  try {
    handler = handlers.matchHandler(input);
  } catch (err) {
    console.log("INPUT", JSON.stringify(input));
    console.error("No handler found for input");
    return { statusCode: 400, body: "Input not recognized" };
  }

  let headers: Record<string, string> = {
    "Access-Control-Allow-Origin": "*",
  };

  if (handler.method.toLowerCase() === "options") {
    const reqHeaders = handler.headers as Record<string, string>;
    headers = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods":
        reqHeaders["access-control-request-method"],
      "Access-Control-Allow-Headers":
        reqHeaders["access-control-request-headers"],
    };
    console.log("CORS request service");
    return { statusCode: 200, headers } as LambdaResponse;
  }

  const path = handler.path as string[];
  if (path[0] === "docs") {
    let filename: string;
    let contentType: string;
    if (path.length > 1) {
      filename = path.slice(1).join("/");
      const format = handler.format;
      if (format) {
        filename += "." + format;
        contentType = mime.lookup(filename) || "application/octet-stream";
      } else {
        contentType = "application/octet-stream";
      }
    } else {
      filename = "index.html";
      contentType = "text/html";
    }
    filename =
      process.cwd() + "/node_modules/redleaf-ishell/swagger/" + filename;
    const data = fs.readFileSync(filename);
    console.log("Docs file", filename, data.length);
    return {
      statusCode: 200,
      headers: {
        ...headers,
        "Content-Type": contentType,
        "Access-Control-Allow-Origin": "*",
        "Content-Source": "static",
      },
      body: data.toString(),
    } as LambdaResponse;
  }

  const requestHeaders = { ...handler.headers, _handler_type: handler.type };

  try {
    if (process.env.AWS_LOG_IO === "true") {
      console.log("INPUT", JSON.stringify(input));
    } else {
      console.log(handler.shortInputLog(input));
    }
    let response: Response = await target.execute(
      path,
      handler.params as Record<string, string | number | boolean>,
      handler.method,
      handler.payload as object | null,
      requestHeaders,
    );
    response = handler.processResponse(response, headers);
    return {
      statusCode: response.returnCode,
      headers: response.headers,
      body: response.content
      // ,body:
      //   response.contentType === "application/json"
      //     ? JSON.stringify(response.content)
      //     : String(response.content),
    } as LambdaResponse;
  } catch (err) {
    if (process.env.AWS_LOG_IO !== "true") {
      console.log("INPUT", JSON.stringify(input));
    }
    if (err instanceof BaseError) {
      let json: any = err.toJSON();
      console.error(json);
      return {
        statusCode: err.statusCode,
        headers,
        body: JSON.stringify(json),
      };
    }

    const msg = (err as Error).message;
    const params = handler.params as Record<string, string | number | boolean>;
    const trace =
      params["stacktrace"] !== "false"
        ? (err as Error).stack
            ?.split("\n")
            .slice(1)
            .map((line) => line.trim())
        : undefined;
    console.error(
      JSON.stringify({
        error: msg,
        trace: trace,
      }),
    );
    return {
      statusCode: 500,
      headers,
      body:
        JSON.stringify({ error: msg, code: 500 }) ||
        "Internal Application Error",
    };
  } finally {
    // Lambda may freeze the process once we return, so wait for the hook to finish.
    // A failing hook is logged and must not replace the response.
    try {
      await lambdaInvocationEndHook?.();
    } catch (err) {
      console.error("Lambda invocation end hook failed", err);
    }
  }
};

let lambdaInvocationEndHook: (() => void | Promise<void>) | null = null;

export const setLambdaInvocationEndHook = (hook: () => void | Promise<void>) => {
  lambdaInvocationEndHook = hook;
};
