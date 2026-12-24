// Unified formula grammar for DayDayOS `.dbase` tables (single source of truth).
// Standardized on Feishu / Excel-style `[字段名]` & `[关联字段].[目标字段]` references,
// with flexible business-friendly operators (`=`/`==`, `!=`/`<>`, `AND`/`&&`, `OR`/`||`,
// `NOT`/`!`, `&` concat, optional leading `=`) and case-insensitive function names.
// Legacy `prop("字段名")` is handled in the evaluator purely for existing `.dbase` compatibility.
//
// Compile to BOTH Python (backend authoritative evaluator) and TypeScript (frontend instant
// syntax check, Chinese punctuation hints, and autocomplete).
grammar DbaseFormula;

formula
    : EQ? expr EOF
    ;

expr
    : orExpr
    ;

orExpr
    : andExpr (OR andExpr)*
    ;

andExpr
    : notExpr (AND notExpr)*
    ;

notExpr
    : NOT notExpr
    | cmpExpr
    ;

cmpExpr
    : concatExpr ((EQ | NEQ | LT | LTE | GT | GTE) concatExpr)?
    ;

concatExpr
    : addExpr (AMP addExpr)*
    ;

addExpr
    : mulExpr ((PLUS | MINUS) mulExpr)*
    ;

mulExpr
    : unaryExpr ((STAR | SLASH | PERCENT) unaryExpr)*
    ;

unaryExpr
    : (PLUS | MINUS) unaryExpr
    | atom
    ;

atom
    : LPAREN expr RPAREN          # ParenExpr
    | funcCall                    # CallExpr
    | fieldRef                    # FieldExpr
    | IDENT                       # VarExpr
    | literal                     # LiteralExpr
    ;

funcCall
    : funcName LPAREN argList? RPAREN
    ;

funcName
    : IDENT
    | AND
    | OR
    ;

argList
    : expr (COMMA expr)*
    ;

fieldRef
    : BRACKET_REF (DOT BRACKET_REF)*
    ;

literal
    : NUMBER                      # NumberLit
    | STRING                      # StringLit
    | TRUE                        # TrueLit
    | FALSE                       # FalseLit
    | NULL                        # NullLit
    ;

// Case-insensitive keywords & logical operators
TRUE  : T R U E ;
FALSE : F A L S E ;
NULL  : N U L L ;
AND   : A N D | '&&' ;
OR    : O R | '||' ;
NOT   : N O T | '!' ;

// Operators & punctuation
EQ      : '==' | '=' ;
NEQ     : '!=' | '<>' ;
LTE     : '<=' ;
GTE     : '>=' ;
LT      : '<' ;
GT      : '>' ;
AMP     : '&' ;
PLUS    : '+' ;
MINUS   : '-' ;
STAR    : '*' ;
SLASH   : '/' ;
PERCENT : '%' ;
DOT     : '.' ;
COMMA   : ',' ;
LPAREN  : '(' ;
RPAREN  : ')' ;

// Field references: standardized on `[字段名]` (Feishu/Excel style).
BRACKET_REF
    : '[' ( '\\' . | ~[\]\r\n] )+ ']'
    ;

// Number literals: integers and decimals
NUMBER
    : [0-9]+ ('.' [0-9]+)?
    | '.' [0-9]+
    ;

// String literals: double or single quotes with escape sequences
STRING
    : '"' ( '\\' . | ~["\\\r\n] )* '"'
    | '\'' ( '\\' . | ~['\\\r\n] )* '\''
    ;

// Function & local variable identifiers (ASCII + CJK hanzi for business-friendly LET bindings;
// full-width punctuation stays outside \u4e00-\u9fff so Chinese comma/paren hints are preserved).
IDENT
    : [a-zA-Z_\u4e00-\u9fff] [a-zA-Z0-9_\u4e00-\u9fff]*
    ;

WS
    : [ \t\r\n]+ -> skip
    ;

fragment A : [aA] ;
fragment B : [bB] ;
fragment C : [cC] ;
fragment D : [dD] ;
fragment E : [eE] ;
fragment F : [fF] ;
fragment G : [gG] ;
fragment H : [hH] ;
fragment I : [iI] ;
fragment J : [jJ] ;
fragment K : [kK] ;
fragment L : [lL] ;
fragment M : [mM] ;
fragment N : [nN] ;
fragment O : [oO] ;
fragment P : [pP] ;
fragment Q : [qQ] ;
fragment R : [rR] ;
fragment S : [sS] ;
fragment T : [tT] ;
fragment U : [uU] ;
fragment V : [vV] ;
fragment W : [wW] ;
fragment X : [xX] ;
fragment Y : [yY] ;
fragment Z : [zZ] ;
