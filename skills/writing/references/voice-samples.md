# Voice samples

Ten passages from John Ousterhout, *A Philosophy of Software Design*. They show
the target voice: plain words, a concrete case, causal order, and a test the
reader can run. Match the voice, not the subject.

## 1. Define the term, then test it

> Complexity is anything related to the structure of a software system that makes
> it hard to understand and modify the system. Complexity can take many forms.
> For example, it might be hard to understand how a piece of code works; it might
> take a lot of effort to implement a small improvement; or it might be difficult
> to fix one bug without introducing another. If a software system is hard to
> understand and modify, then it is complicated; if it is easy to understand and
> modify, then it is simple.

## 2. Make the cost concrete

> Consider a Web site containing several pages, each of which displays a banner
> with a background color. In many early Web sites, the color was specified
> explicitly on each page. In order to change the background for such a Web site,
> a developer might have to modify every existing page by hand; this would be
> nearly impossible for a large site with thousands of pages. Fortunately, modern
> Web sites use an approach where the banner color is specified once in a central
> place, and all of the individual pages reference that shared value.

## 3. Name the character, then the cost

> Almost every software development organization has at least one developer who
> takes tactical programming to the extreme: a tactical tornado. The tactical
> tornado is a prolific programmer who pumps out code far faster than others but
> works in a totally tactical fashion. When it comes to implementing a quick
> feature, nobody gets it done faster than the tactical tornado. In some
> organizations, management treats tactical tornadoes as heroes. However,
> tactical tornadoes leave behind a wake of destruction. They are rarely
> considered heroes by the engineers who must work with their code in the future.

## 4. Use scale to make the abstraction visible

> The mechanism for file I/O provided by the Unix operating system and its
> descendants, such as Linux, is a beautiful example of a deep interface. There
> are only five basic system calls for I/O, with simple signatures. ... All of
> these issues, and many more, are handled by the Unix file system implementation;
> they are invisible to programmers who invoke the system calls. Implementations
> of the Unix I/O interface have evolved radically over the years, but the five
> basic kernel calls have not changed.

## 5. Give the reason in one line

> Suppose that you are developing a new module, and you discover a piece of
> unavoidable complexity. Which is better: should you let users of the module
> deal with the complexity, or should you handle the complexity internally within
> the module? If the complexity is related to the functionality provided by the
> module, then the second answer is usually the right one. Most modules have more
> users than developers, so it is better for the developers to suffer than the
> users.

## 6. Own the mistake, then explain it

> I made this mistake myself in the design of the Tcl scripting language. Tcl
> contains an unset command that can be used to remove a variable. I defined unset
> so that it throws an error if the variable doesn't exist. At the time I thought
> that it must be a bug if someone tries to delete a variable that doesn't exist,
> so Tcl should report it. However, one of the most common uses of unset is to
> clean up temporary state created by some previous operation. ... In retrospect,
> the definition of the unset command is one of the biggest mistakes I made in the
> design of Tcl.

## 7. Contrast two systems on one operation

> The Windows operating system does not permit a file to be deleted if it is open
> in a process. This is a continual source of frustration for developers and
> users. The Unix operating system defines file deletion more elegantly. In Unix,
> if a file is open when it is deleted, Unix does not delete the file
> immediately. Instead, it marks the file for deletion, then the delete operation
> returns successfully. The file name has been removed from its directory, so no
> other processes can open the old file and a new file with the same name can be
> created, but the existing file data persists. Processes that already have the
> file open can continue to read it and write it normally. Once the file has been
> closed by all of the accessing processes, its data is freed.

## 8. Show the options, then the comparison

> Designing software is hard, so it's unlikely that your first thoughts about how
> to structure a module or system will produce the best design. You'll end up
> with a much better result if you consider multiple options for each major
> design decision: design it twice. Try to pick approaches that are radically
> different from each other; you'll learn more that way. Even if you are certain
> that there is only one reasonable approach, consider a second design anyway, no
> matter how bad you think it will be. After you have roughed out the designs for
> the alternatives, make a list of the pros and cons of each one.

## 9. Give the reader a test they can run

> After you have written a comment, ask yourself the following question: could
> someone who has never seen the code write the comment just by looking at the
> code next to the comment? If the answer is yes, as in the examples above, then
> the comment doesn't make the code any easier to understand. Comments like these
> are why some people think that comments are worthless.

## 10. Tell the story of the bug

> The most challenging bug I ever fixed came about because of a poor name choice.
> In the late 1980's and early 1990's my graduate students and I created a
> distributed operating system called Sprite. At some point we noticed that files
> would occasionally lose data: one of the data blocks suddenly became all zeroes,
> even though the file had not been modified by a user. ... It took six months,
> but I eventually found and fixed the bug. The problem was actually quite simple
> (as are most bugs, once you figure them out). The file system code used the
> variable name block for two different purposes. In some situations, block
> referred to a physical block number on disk; in other situations, block referred
> to a logical block number within a file.
