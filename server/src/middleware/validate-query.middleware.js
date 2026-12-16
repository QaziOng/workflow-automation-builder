export function validateQuery(schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req.query ?? {});

    if (!result.success) {
      return next(result.error);
    }

    req.validatedQuery = result.data;
    return next();
  };
}
